package demo

import (
	"context"
	"errors"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/IAMichan/atrium/core/internal/model"
	"github.com/IAMichan/atrium/core/internal/store"
)

// coders are the coding agents of the demo, per chat ID.
type coders struct {
	sync.Mutex
	byChat map[string]*model.Coder
}

const (
	codeAsks  = "Speed up the photo wall"
	codeStops = "Update the packages"
	codePlans = "Offline mode for the notes"
)

var errNoCoder = errors.New("there is no coding agent in this chat")

func (s *Sim) seedCoder(ch *model.Chat) {
	c := &model.Coder{
		ThreadID: ch.ID, EnvironmentID: "demo", Project: "photo-wall", Branch: "main", Status: model.CoderDone, Control: true,
		Queued: []model.CoderQueued{}, Model: model.CoderModel{Provider: "claude", Model: "large", Options: []model.CoderSelection{{ID: "effort", Value: "high"}}},
		Access: "approval-required", Delivery: model.CoderSteer,
	}
	switch ch.Title {
	case codeAsks:
		c.Status, c.Branch = model.CoderWaiting, "faster-photos"
		c.Request = &model.CoderRequest{ID: "q", Kind: "questions", Questions: []model.CoderQuestion{{
			ID: "format", Question: "Which format should the small photos get?", Own: true, Options: []model.CoderOption{
				{Value: "webp", Label: "WebP", Description: "Small, and every browser shows it."},
				{Value: "avif", Label: "AVIF", Description: "Smaller still, but slower to make."},
			},
		}}}
	case codeStops:
		c.Status = model.CoderWaiting
		c.Request = &model.CoderRequest{ID: "a", Kind: "approval", Prompt: "npm install --save-dev vite@latest", Reason: "It changes the packages of the project.", Decisions: []model.CoderDecision{
			{ID: "accept", Label: "Allow once"}, {ID: "acceptForSession", Label: "Allow for this session"}, {ID: "decline", Label: "Decline"},
		}}
	case codePlans:
		c.Project, c.Planning = "notes", true
		c.Plan = "1. Keep the notes in the browser\n2. Send changes when there is a connection\n3. Show which notes still wait"
	}
	s.coders.Lock()
	s.coders.byChat[ch.ID] = c
	s.coders.Unlock()
}

// withCoder changes an agent and tells the app.
func (s *Sim) withCoder(chatID string, fn func(*model.Coder) error) error {
	s.coders.Lock()
	c := s.coders.byChat[chatID]
	err := errNoCoder
	if c != nil {
		err = fn(c)
	}
	s.coders.Unlock()
	if err == nil {
		s.store.Emit("coder.updated", map[string]string{"chat_id": chatID})
	}
	return err
}

func (s *Sim) Coder(_ context.Context, ch *model.Chat) (*model.Coder, error) {
	s.coders.Lock()
	defer s.coders.Unlock()
	c := s.coders.byChat[ch.ID]
	if c == nil {
		return nil, errNoCoder
	}
	out := *c
	out.Queued = slices.Clone(c.Queued)
	return &out, nil
}

func (s *Sim) CoderAct(ctx context.Context, ch *model.Chat, a model.CoderAction) error {
	work := ""
	err := s.withCoder(ch.ID, func(c *model.Coder) error {
		switch a.Do {
		case "stop":
			c.Status, c.Request, c.Held = model.CoderStopped, nil, len(c.Queued) > 0
		case "decide", "answer", "dismiss":
			if c.Request == nil || c.Request.ID != a.ID {
				return errors.New("this was answered already")
			}
			c.Request, work = nil, "Thanks, I go on with that."
			if a.Decision == "decline" || a.Do == "dismiss" {
				work = "All right, then I leave it as it is."
			}
		case "settle", "unsettle":
			c.Settled = a.Do == "settle"
		case "model":
			if a.Model == nil {
				return errors.New("choose a model")
			}
			c.Model = *a.Model
		case "access":
			c.Access = a.Access
		case "planning":
			c.Planning = a.Planning
		case "delivery":
			c.Delivery = a.Delivery
		case "build":
			c.Plan, c.Planning, work = "", false, "The plan is carried out. All tests pass."
		case "send-queued", "drop-queued":
			i := slices.IndexFunc(c.Queued, func(q model.CoderQueued) bool { return q.ID == a.ID })
			if i < 0 {
				return errors.New("this message is not waiting any more")
			}
			if a.Do == "send-queued" {
				work = "Got it, I take that along."
			}
			c.Queued = slices.Delete(c.Queued, i, i+1)
		case "resume-queue":
			c.Held = false
		default:
			return errors.New("the demo does not know this")
		}
		return nil
	})
	if err != nil {
		return err
	}
	if a.Do == "settle" || a.Do == "unsettle" {
		away := a.Do == "settle"
		_, err = s.store.PatchChat(ctx, ch.ID, store.ChatPatch{Archived: &away})
	}
	if work != "" {
		s.work(ch, work)
	}
	return err
}

// work makes an agent busy for a moment, after which it says something.
func (s *Sim) work(ch *model.Chat, said string) {
	_ = s.withCoder(ch.ID, func(c *model.Coder) error {
		c.Status = model.CoderWorking
		return nil
	})
	s.after(8*time.Second, func(ctx context.Context) {
		stopped := false
		_ = s.withCoder(ch.ID, func(c *model.Coder) error {
			stopped = c.Status != model.CoderWorking
			if !stopped {
				c.Status, c.Queued = model.CoderDone, []model.CoderQueued{}
			}
			return nil
		})
		if !stopped {
			_, _ = s.store.InsertMessage(ctx, store.NewMessage{
				ID: s.nextID(), ChatID: ch.ID, SenderID: "t3-claude", SenderName: "Claude", Text: said, CountUnread: true,
			})
		}
	})
}

// toCoder is what a message in the chat of an agent does.
func (s *Sim) toCoder(ch *model.Chat, id, text string) {
	busy := false
	_ = s.withCoder(ch.ID, func(c *model.Coder) error {
		busy = c.Status == model.CoderWorking
		if busy && c.Delivery == model.CoderQueue {
			c.Queued = append(c.Queued, model.CoderQueued{ID: id, Text: text})
		}
		c.Request = nil
		return nil
	})
	if !busy {
		s.work(ch, "Done. (This is an automatic demo reply.)")
	}
}

func (s *Sim) CoderChoices(_ context.Context, accountID string) (*model.CoderChoices, error) {
	if network(accountID) != "t3code" {
		return nil, errNoCoder
	}
	effort := []model.CoderSetting{{ID: "effort", Name: "Effort", Value: "high", Choices: []model.CoderOption{
		{Value: "low", Label: "Low"}, {Value: "medium", Label: "Medium"}, {Value: "high", Label: "High"},
	}}}
	return &model.CoderChoices{
		Name: "Studio computer", Control: true, Access: "approval-required",
		Projects: []model.CoderProject{{ID: "photo-wall", Name: "photo-wall"}, {ID: "notes", Name: "notes"}},
		Providers: []model.CoderProvider{
			{ID: "claude", Name: "Claude", Models: []model.CoderModelEntry{{ID: "large", Name: "Large", Default: true, Options: effort}, {ID: "small", Name: "Small"}}},
			{ID: "codex", Name: "Codex", Models: []model.CoderModelEntry{{ID: "standard", Name: "Standard", Default: true, Options: effort}}},
		},
		Model: &model.CoderModel{Provider: "claude", Model: "large"},
	}, nil
}

func (s *Sim) CoderStart(ctx context.Context, accountID string, in model.CoderStart) (*model.Chat, error) {
	text := strings.TrimSpace(in.Text)
	if network(accountID) != "t3code" || text == "" || in.Model == nil {
		return nil, errors.New("write what the agent has to do")
	}
	title, _, _ := strings.Cut(text, "\n")
	if r := []rune(title); len(r) > 60 {
		title = string(r[:59]) + "…"
	}
	ch, err := s.resolve(ctx, "!demo.t"+s.nextID()+":demo", store.ChatMeta{
		AccountID: accountID, Network: "t3code", Kind: "group", Title: title,
	})
	if err != nil {
		return nil, err
	}
	s.seedCoder(ch)
	if err = s.withCoder(ch.ID, func(c *model.Coder) error {
		c.Project, c.Model, c.Access, c.Planning = in.Project, *in.Model, in.Access, in.Planning
		return nil
	}); err != nil {
		return nil, err
	}
	if _, err = s.SendText(ctx, ch, model.Outgoing{Text: text, TxnID: in.Key}); err != nil {
		return nil, err
	}
	return s.store.GetChat(ctx, ch.ID)
}
