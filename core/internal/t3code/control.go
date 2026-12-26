package t3code

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"

	"maunium.net/go/mautrix/bridgev2"
	"maunium.net/go/mautrix/bridgev2/database"
	"maunium.net/go/mautrix/bridgev2/networkid"
	"maunium.net/go/mautrix/event"

	"github.com/IAMichan/atrium/core/internal/model"
)

const (
	maxText = 120000
	// buildPlan is what T3 Code itself says when the person takes over a plan.
	buildPlan = "PLEASE IMPLEMENT THIS PLAN:\n"
)

var errReadOnly = errors.New("this account may only read. Connect T3 Code again to steer the agents from here")

func (c *client) GetCapabilities(context.Context, *bridgev2.Portal) *event.RoomFeatures {
	f := &event.RoomFeatures{ID: "app.atrium.t3code.1", MaxTextLength: maxText, ReadReceipts: true}
	if c.link.credentials().can(scopeControl) {
		image := &event.FileFeatures{MimeTypes: map[string]event.CapabilitySupportLevel{}, MaxSize: maxImage, Caption: event.CapLevelFullySupported, MaxCaptionLength: maxText}
		for _, t := range imageTypes {
			image.MimeTypes[t] = event.CapLevelFullySupported
		}
		file := &event.FileFeatures{MimeTypes: map[string]event.CapabilitySupportLevel{"*/*": event.CapLevelFullySupported}, MaxSize: maxFile, Caption: event.CapLevelFullySupported, MaxCaptionLength: maxText}
		f.File = event.FileFeatureMap{event.MsgImage: image, event.MsgFile: file, event.MsgVideo: file, event.MsgAudio: file}
	}
	return f
}

// send gives T3 Code a command. The id makes a repeated one harmless.
func (c *client) send(ctx context.Context, id string, command map[string]any) error {
	if !c.link.credentials().can(scopeControl) {
		return errReadOnly
	}
	w, err := c.current()
	if err != nil {
		return err
	}
	command["commandId"] = id
	return w.ask(ctx, "orchestration.dispatchCommand", command, nil)
}

func (c *client) do(ctx context.Context, thread, kind string, more map[string]any) error {
	command := map[string]any{"type": kind, "threadId": thread}
	for k, v := range more {
		command[k] = v
	}
	return c.send(ctx, "atrium:"+randomID(), command)
}

// madeOf gives the same id for the same message, however often it is sent.
func madeOf(key string) string {
	sum := sha256.Sum256([]byte(key))
	return "atrium-" + hex.EncodeToString(sum[:16])
}

func (c *client) HandleMatrixMessage(ctx context.Context, msg *bridgev2.MatrixMessage) (*bridgev2.MatrixMessageResponse, error) {
	id, text := string(msg.Portal.ID), msg.Content.Body
	c.mu.Lock()
	t := c.threads[id]
	var pending *model.CoderRequest
	if t != nil && t.shell.Pending != nil && t.detail.request != nil && t.detail.request.ID == t.shell.Pending.ID {
		pending = t.detail.request
	}
	c.mu.Unlock()
	if t == nil {
		return nil, errors.New("T3 Code no longer has this thread on its list. Open it there first")
	}
	files := []attachment{}
	switch msg.Content.MsgType {
	case event.MsgText, event.MsgNotice, event.MsgEmote:
	case event.MsgImage, event.MsgFile, event.MsgVideo, event.MsgAudio:
		if !c.link.credentials().can(scopeControl) {
			return nil, errReadOnly
		}
		f, err := c.upload(ctx, msg.Content)
		if err != nil {
			return nil, err
		}
		files = append(files, *f)
		text = msg.Content.GetCaption()
	default:
		return nil, bridgev2.ErrUnsupportedMessageType
	}
	mid := madeOf(string(msg.Event.ID))
	res := &bridgev2.MatrixMessageResponse{DB: &database.Message{
		ID: networkid.MessageID(mid), SenderID: networkid.UserID(c.login.ID), Timestamp: time.Now(),
	}}
	// What is typed while the agent asks one thing is the answer to it.
	if pending != nil && len(files) == 0 && pending.Kind == "questions" && len(pending.Questions) == 1 {
		if answer, ok := typed(&pending.Questions[0], text); ok {
			// T3 Code puts the answer in the thread as a message with this id. It is in the chat already.
			mid := "async-answer:" + pending.ID
			c.pass(id, mid)
			res.DB.ID = networkid.MessageID(mid)
			return res, c.do(ctx, id, "runtime-request.respond", map[string]any{
				"requestId": pending.ID, "answers": map[string]any{pending.Questions[0].ID: answer},
			})
		}
	}
	return res, c.say(ctx, id, mid, text, files, msg.Portal.Metadata.(*portalMetadata).Queue, nil)
}

// typed makes an answer of a text: the option with that name, or the text itself.
func typed(q *model.CoderQuestion, text string) (any, bool) {
	text = strings.TrimSpace(text)
	answer, ok := text, q.Own && text != ""
	for _, o := range q.Options {
		if strings.EqualFold(o.Label, text) {
			answer, ok = o.Value, true
		}
	}
	if q.Multiple {
		return []string{answer}, ok
	}
	return answer, ok
}

func (c *client) say(ctx context.Context, thread, mid, text string, files []attachment, queue bool, more map[string]any) error {
	command := map[string]any{
		"type": "message.dispatch", "threadId": thread, "messageId": mid, "createdBy": "user", "creationSource": "web",
		"text": text, "attachments": files,
	}
	if queue {
		command["dispatchMode"], command["explicitQueue"] = map[string]string{"type": "queue_after_active"}, true
	} else {
		command["dispatchMode"], command["deliveryIntent"] = map[string]string{"type": "start_immediately"}, "auto"
	}
	for k, v := range more {
		command[k] = v
	}
	c.pass(thread, mid)
	return c.send(ctx, "atrium:"+mid, command)
}

// pass remembers that a message is in the chat already.
func (c *client) pass(thread, id string) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if t := c.threads[thread]; t != nil {
		t.passed[id] = true
	}
}

func (c *client) HandleMatrixReadReceipt(ctx context.Context, msg *bridgev2.MatrixReadReceipt) error {
	c.mu.Lock()
	t := c.threads[string(msg.Portal.ID)]
	news := t != nil && (t.shell.VisitedAt == nil || t.shell.VisitedAt.Before(t.shell.UpdatedAt))
	c.mu.Unlock()
	if !news || msg.Implicit || !c.link.credentials().can(scopeControl) {
		return nil
	}
	return c.do(ctx, string(msg.Portal.ID), "thread.visit", map[string]any{"visitedAt": time.Now().UTC().Format(time.RFC3339Nano)})
}

func (c *client) HandleRoomTag(ctx context.Context, msg *bridgev2.MatrixRoomTag) error {
	_, pinned := msg.Content.Tags[event.RoomTagFavourite]
	meta := msg.Portal.Metadata.(*portalMetadata)
	if meta.Pinned == pinned || !c.link.credentials().can(scopeControl) {
		return nil
	}
	kind := "thread.unpin"
	if pinned {
		kind = "thread.pin"
	}
	if err := c.do(ctx, string(msg.Portal.ID), kind, nil); err != nil {
		return err
	}
	meta.Pinned = pinned
	return msg.Portal.Save(ctx)
}

func (c *client) HandleMatrixRoomName(ctx context.Context, msg *bridgev2.MatrixRoomName) (bool, error) {
	name := strings.TrimSpace(msg.Content.Name)
	if name == "" {
		return false, errors.New("a thread needs a name")
	}
	if err := c.do(ctx, string(msg.Portal.ID), "thread.metadata.update", map[string]any{"title": name}); err != nil {
		return false, err
	}
	msg.Portal.Name, msg.Portal.NameSet = name, true
	return true, nil
}

// PutAway settles a thread, or takes it back.
func (c *client) PutAway(ctx context.Context, portal *bridgev2.Portal, away bool) error {
	c.mu.Lock()
	t := c.threads[string(portal.ID)]
	same := t != nil && t.shell.open(time.Now()) != away
	c.mu.Unlock()
	if same || !c.link.credentials().can(scopeControl) {
		return nil
	}
	if away {
		return c.do(ctx, string(portal.ID), "thread.settle", nil)
	}
	return c.do(ctx, string(portal.ID), "thread.unsettle", map[string]any{"reason": "user"})
}

// Status says how the agent of a chat is doing.
func (c *client) Status(ctx context.Context, portal *bridgev2.Portal) (*model.Coder, error) {
	id := string(portal.ID)
	c.mu.Lock()
	t := c.threads[id]
	unknown := t != nil && !t.known && (t.shell.Pending != nil || t.shell.PlanReady || running(t.shell.Status))
	c.mu.Unlock()
	if t == nil {
		return nil, bridgev2.ErrNotLoggedIn
	}
	if unknown {
		if snap, err := c.fetch(ctx, id); err == nil {
			d := detailOf(&snap.Projection)
			c.mu.Lock()
			t.detail, t.known = d, true
			c.mu.Unlock()
		}
	}
	c.mu.Lock()
	out := c.state(t)
	c.mu.Unlock()
	if portal.Metadata.(*portalMetadata).Queue {
		out.Delivery = model.CoderQueue
	}
	return out, nil
}

// Act does something with the agent of a chat.
func (c *client) Act(ctx context.Context, portal *bridgev2.Portal, a model.CoderAction) error {
	id := string(portal.ID)
	c.mu.Lock()
	t := c.threads[id]
	var s shellThread
	var d detail
	if t != nil {
		s, d = t.shell, t.detail
	}
	c.mu.Unlock()
	if t == nil {
		return bridgev2.ErrNotLoggedIn
	}
	defer func() {
		// Without this the queue and the plan stay as they were in a chat that is not open.
		c.mu.Lock()
		t.known = t.follow != nil
		c.mu.Unlock()
	}()
	switch a.Do {
	case "stop":
		if s.ActiveRun == "" {
			return c.do(ctx, id, "thread.stop", nil)
		}
		// Without this the next message in the queue would start at once.
		return c.do(ctx, id, "run.interrupt", map[string]any{"runId": s.ActiveRun, "holdQueue": true})
	case "decide":
		if !slices.Contains([]string{"accept", "acceptForSession", "acceptAlways", "decline", "cancel"}, a.Decision) {
			return errors.New("T3 Code does not know this decision")
		}
		more := map[string]any{"requestId": a.ID, "decision": a.Decision}
		if a.Feedback != "" {
			more["feedback"] = a.Feedback
		}
		return c.do(ctx, id, "runtime-request.respond", more)
	case "answer":
		return c.do(ctx, id, "runtime-request.respond", map[string]any{"requestId": a.ID, "answers": a.Answers})
	case "dismiss":
		return c.do(ctx, id, "thread.user-input.dismiss", map[string]any{"requestId": a.ID})
	case "settle", "unsettle":
		return c.PutAway(ctx, portal, a.Do == "settle")
	case "model":
		if a.Model == nil || a.Model.Provider == "" || a.Model.Model == "" {
			return errors.New("choose a model")
		}
		kind := "thread.model-selection.set"
		if a.Model.Provider != s.Model.Instance {
			kind = "provider.switch"
		}
		return c.do(ctx, id, kind, map[string]any{"modelSelection": toSelection(a.Model)})
	case "access":
		if !slices.Contains(accessModes, a.Access) {
			return errors.New("T3 Code does not know this kind of access")
		}
		err := c.do(ctx, id, "thread.runtime-mode.set", map[string]any{"runtimeMode": a.Access})
		if err != nil && strings.Contains(err.Error(), "active turn") {
			return errors.New("an agent can only get other access while it does not work. Stop it first, or wait until it is done")
		}
		return err
	case "planning":
		return c.do(ctx, id, "thread.interaction-mode.set", map[string]any{"interactionMode": interaction(a.Planning)})
	case "delivery":
		meta := portal.Metadata.(*portalMetadata)
		meta.Queue = a.Delivery == model.CoderQueue
		if err := portal.Save(ctx); err != nil {
			return err
		}
		if c.conn.Changed != nil {
			c.conn.Changed(portal)
		}
		return nil
	case "build":
		if d.planID == "" || d.plan == "" {
			return errors.New("there is no plan to carry out")
		}
		if err := c.do(ctx, id, "thread.interaction-mode.set", map[string]any{"interactionMode": "default"}); err != nil {
			return err
		}
		return c.say(ctx, id, madeOf(d.planID), buildPlan+d.plan, []attachment{}, false, map[string]any{
			"sourcePlanRef": map[string]string{"threadId": id, "planId": d.planID},
		})
	case "send-queued":
		if s.ActiveRun == "" {
			return c.do(ctx, id, "queued-run.start", map[string]any{"runId": a.ID})
		}
		return c.do(ctx, id, "queued-message.promote-to-steer", map[string]any{"queuedRunId": a.ID, "targetRunId": s.ActiveRun})
	case "drop-queued":
		return c.do(ctx, id, "queued-run.cancel", map[string]any{"runId": a.ID})
	case "resume-queue":
		return c.do(ctx, id, "queue.resume", nil)
	}
	return fmt.Errorf("unknown action %q", a.Do)
}

var accessModes = []string{"approval-required", "auto-accept-edits", "auto", "full-access"}

func interaction(planning bool) string {
	if planning {
		return "plan"
	}
	return "default"
}

// Choices says what a new agent can be started with.
func (c *client) Choices(ctx context.Context) (*model.CoderChoices, error) {
	c.loadConfig(ctx)
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.config == nil {
		return nil, bridgev2.ErrNotLoggedIn
	}
	set := &c.config.Settings
	out := &model.CoderChoices{
		Name: c.login.RemoteName, Control: c.link.credentials().can(scopeControl), Projects: []model.CoderProject{},
		Providers: []model.CoderProvider{}, Access: firstOf(set.Runtime, "full-access"), Worktree: set.Worktree == "worktree",
	}
	if set.Model != nil {
		m := fromSelection(set.Model)
		out.Model = &m
	}
	for _, p := range c.projects {
		if p.ArchivedAt != nil {
			continue
		}
		cp := model.CoderProject{ID: p.ID, Name: p.Title}
		if p.Model != nil {
			m := fromSelection(p.Model)
			cp.Model = &m
		}
		if p.EnvMode != "" {
			own := p.EnvMode == "worktree"
			cp.Worktree = &own
		}
		out.Projects = append(out.Projects, cp)
	}
	pinned := func(id string) bool { return c.projects[id].PinnedAt != nil }
	slices.SortFunc(out.Projects, func(a, b model.CoderProject) int {
		if pinned(a.ID) != pinned(b.ID) {
			if pinned(a.ID) {
				return -1
			}
			return 1
		}
		return strings.Compare(strings.ToLower(a.Name), strings.ToLower(b.Name))
	})
	for _, p := range c.config.Providers {
		if !p.Enabled || len(p.Models) == 0 {
			continue
		}
		cp := model.CoderProvider{ID: p.Instance, Name: firstOf(p.Name, p.Driver, p.Instance)}
		for _, m := range p.Models {
			entry := model.CoderModelEntry{ID: m.Slug, Name: firstOf(m.Name, m.Slug), Default: m.Default}
			if m.Capabilities != nil {
				for _, o := range m.Capabilities.Options {
					s := model.CoderSetting{ID: o.ID, Name: o.Label, Value: o.Current}
					for _, v := range o.Options {
						s.Choices = append(s.Choices, model.CoderOption{Value: v.ID, Label: v.Label, Description: v.About})
						if v.Default && s.Value == nil {
							s.Value = v.ID
						}
					}
					entry.Options = append(entry.Options, s)
				}
			}
			cp.Models = append(cp.Models, entry)
		}
		out.Providers = append(out.Providers, cp)
	}
	return out, nil
}

// Launch starts an agent.
func (c *client) Launch(ctx context.Context, in model.CoderStart) (networkid.PortalKey, error) {
	var none networkid.PortalKey
	text := strings.TrimSpace(in.Text)
	switch {
	case !c.link.credentials().can(scopeControl):
		return none, errReadOnly
	case text == "" || len([]rune(text)) > maxText:
		return none, errors.New("write what the agent has to do")
	case in.Project == "":
		return none, errors.New("choose a project")
	case in.Model == nil || in.Model.Provider == "" || in.Model.Model == "":
		return none, errors.New("choose a model")
	case !slices.Contains(accessModes, in.Access):
		return none, errors.New("choose what the agent may do")
	}
	w, err := c.current()
	if err != nil {
		return none, err
	}
	mid := madeOf(firstOf(in.Key, randomID()))
	place := map[string]string{"type": "root"}
	if in.Worktree {
		place["type"] = "worktree"
	}
	title, _, _ := strings.Cut(text, "\n")
	var out struct {
		Thread string `json:"threadId"`
	}
	err = w.ask(ctx, "orchestration.launchThread", map[string]any{
		"commandId": "atrium:" + mid, "creationSource": "web", "projectId": in.Project, "title": clip(title, 60), "generateTitle": true,
		"modelSelection": toSelection(in.Model), "runtimeMode": in.Access, "interactionMode": interaction(in.Planning),
		"workspaceStrategy": place, "initialMessage": map[string]any{"messageId": mid, "text": text, "attachments": []attachment{}},
	}, &out)
	if err != nil {
		return none, err
	}
	if out.Thread == "" {
		return none, errors.New("T3 Code did not start the thread")
	}
	return c.portalKey(out.Thread), nil
}

// Chat waits until the thread is on the list and has its chat.
func (c *client) Chat(ctx context.Context, key networkid.PortalKey) (*bridgev2.Portal, error) {
	for range 100 {
		portal, err := c.conn.br.GetExistingPortalByKey(ctx, key)
		if err != nil {
			return nil, err
		}
		if portal != nil && portal.MXID != "" {
			return portal, nil
		}
		select {
		case <-ctx.Done():
			return nil, ctx.Err()
		case <-time.After(100 * time.Millisecond):
		}
	}
	return nil, errors.New("the agent started, but its chat is not here yet")
}
