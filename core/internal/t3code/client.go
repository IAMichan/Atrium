package t3code

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"slices"
	"strings"
	"sync"
	"time"

	"go.mau.fi/util/ptr"
	"maunium.net/go/mautrix/bridgev2"
	"maunium.net/go/mautrix/bridgev2/database"
	"maunium.net/go/mautrix/bridgev2/networkid"
	"maunium.net/go/mautrix/bridgev2/simplevent"
	"maunium.net/go/mautrix/bridgev2/status"
	"maunium.net/go/mautrix/event"

	"github.com/IAMichan/atrium/core/internal/model"
)

var (
	// readAfter is how long a change waits before the messages are read. T3 Code tells a moment later
	// that the person is looking at the thread there, and then it needs no notification here.
	readAfter = 2 * time.Second
	// retryFirst and retryMost are the waits after a lost connection. The computer is often off.
	retryFirst = 2 * time.Second
	retryMost  = time.Minute
	// followAfter is how long a thread is still followed after the person left the chat.
	followAfter = 2 * time.Minute
)

const (
	typingFor   = 60 * time.Second
	typingEvery = 45 * time.Second
	configFor   = time.Hour
	// stillNews is how old an answer may be to count as new in a chat that was just made.
	stillNews = time.Hour
)

// client implements bridgev2.NetworkAPI for one T3 Code.
type client struct {
	conn  *Connector
	login *bridgev2.UserLogin
	link  *link

	mu       sync.Mutex
	stop     context.CancelFunc
	ctx      context.Context // of the connection
	wire     *wire           // nil while there is no connection
	log      string          // the id of the event log
	projects map[string]project
	threads  map[string]*thread
	config   *config
	configAt time.Time
	toRead   chan string
}

// thread is what the client remembers of a thread while Atrium runs.
type thread struct {
	shell shellThread
	// told is what the chat was brought up to date with.
	told string
	// read is the moment that the messages were read up to, waiting that a read is on its way.
	read    string
	waiting bool
	// passed has the lines that went to the chat.
	passed map[string]bool
	detail detail
	// known is set when detail was filled from the thread itself.
	known  bool
	shown  string
	typing time.Time

	follow context.CancelFunc
	leave  *time.Timer
}

var (
	_ bridgev2.NetworkAPI                    = (*client)(nil)
	_ bridgev2.BackfillingNetworkAPI         = (*client)(nil)
	_ bridgev2.ReadReceiptHandlingNetworkAPI = (*client)(nil)
	_ bridgev2.ChatViewingNetworkAPI         = (*client)(nil)
	_ bridgev2.TagHandlingNetworkAPI         = (*client)(nil)
	_ bridgev2.RoomNameHandlingNetworkAPI    = (*client)(nil)
	_ Agents                                 = (*client)(nil)
)

func newClient(s *Connector, login *bridgev2.UserLogin) *client {
	c := &client{conn: s, login: login, projects: map[string]project{}, threads: map[string]*thread{}}
	c.link = &link{client: httpClient(s.Server), server: s.Server, cred: login.Metadata.(*loginMetadata).credentials}
	c.link.save = func(cred credentials) error {
		login.Metadata.(*loginMetadata).credentials = cred
		return login.Save(s.br.BackgroundCtx)
	}
	return c
}

// --- connection -----------------------------------------------------------------

func (c *client) Connect(ctx context.Context) {
	c.Disconnect()
	ctx, cancel := context.WithCancel(ctx)
	c.mu.Lock()
	c.stop, c.ctx, c.toRead = cancel, ctx, make(chan string, 1024)
	toRead := c.toRead
	c.mu.Unlock()
	c.login.BridgeState.Send(status.BridgeState{StateEvent: status.StateConnecting})
	go c.run(ctx)
	go c.reader(ctx, toRead)
}

func (c *client) Disconnect() {
	c.mu.Lock()
	stop, w := c.stop, c.wire
	c.stop, c.wire = nil, nil
	for _, t := range c.threads {
		if t.leave != nil {
			t.leave.Stop()
		}
		t.follow, t.leave, t.waiting = nil, nil, false
	}
	c.mu.Unlock()
	if stop != nil {
		stop()
	}
	if w != nil {
		w.close()
	}
}

func (c *client) IsLoggedIn() bool {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.wire != nil
}

// LogoutRemote only forgets the key. A client may not take back its own access in T3 Code; there it
// is in the list of connections, and it ends by itself.
func (c *client) LogoutRemote(context.Context) { c.Disconnect() }

func (c *client) run(ctx context.Context) {
	wait := retryFirst
	for ctx.Err() == nil {
		began := time.Now()
		err := c.session(ctx)
		c.mu.Lock()
		if ctx.Err() == nil {
			c.wire = nil
		}
		c.mu.Unlock()
		if ctx.Err() != nil {
			return
		}
		if errors.Is(err, errSignedOut) {
			c.login.Log.Warn().Msg("T3 Code no longer accepts the sign-in")
			c.login.BridgeState.Send(status.BridgeState{StateEvent: status.StateBadCredentials, Error: "t3code-signed-out"})
			return
		}
		if time.Since(began) > retryMost {
			wait = retryFirst
		}
		c.login.Log.Debug().Err(err).Msg("No connection with T3 Code")
		c.login.BridgeState.Send(status.BridgeState{
			StateEvent: status.StateTransientDisconnect, Error: "t3code-away",
			Message: "T3 Code does not answer. That computer has to be on, with T3 Code open.",
		})
		select {
		case <-ctx.Done():
			return
		case <-time.After(wait):
		}
		wait = min(wait*2, retryMost)
	}
}

const shellQuery = "/api/orchestration/shell?omitIdleSubagents=1&omitOlderSettled=1"

// session holds one connection until it ends.
func (c *client) session(ctx context.Context) error {
	var snap shellSnapshot
	if err := c.link.call(ctx, http.MethodGet, shellQuery, nil, &snap); err != nil {
		return err
	}
	w, err := c.link.dial(ctx)
	if err != nil {
		return err
	}
	defer w.close()
	c.mu.Lock()
	if ctx.Err() != nil {
		c.mu.Unlock()
		return ctx.Err()
	}
	c.wire, c.log = w, snap.EventLog
	c.mu.Unlock()
	c.loadConfig(ctx)
	c.takeAll(&snap)
	c.login.BridgeState.Send(status.BridgeState{StateEvent: status.StateConnected})

	go c.keepTyping(w.ctx)
	_, err = w.stream(ctx, "orchestration.subscribeShell", map[string]any{
		"afterSequence": snap.Sequence, "eventLogId": snap.EventLog, "httpSnapshotFallback": true,
		"omitIdleSubagents": true, "omitOlderSettled": true,
	}, func(raw json.RawMessage) error {
		var it shellItem
		if json.Unmarshal(raw, &it) != nil {
			return nil // a kind of change that is newer than this program
		}
		switch it.Kind {
		case "snapshot":
			if it.Snapshot != nil {
				c.takeAll(it.Snapshot)
			}
		case "snapshot-required":
			return errGone // connecting again reads the whole list
		case "project.updated":
			if it.Project != nil {
				c.mu.Lock()
				c.projects[it.Project.ID] = *it.Project
				c.mu.Unlock()
			}
		case "thread.updated":
			if it.Thread != nil {
				c.take(it.Thread)
			}
		case "thread.removed":
			c.dropped(it.ThreadID, it.Deleted)
		}
		return nil
	})
	if err == nil {
		err = errGone
	}
	return err
}

func (c *client) current() (*wire, error) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.wire == nil {
		return nil, bridgev2.ErrNotLoggedIn
	}
	return c.wire, nil
}

// loadConfig reads which agents there are. It is a big answer, so it is kept for a while.
func (c *client) loadConfig(ctx context.Context) {
	c.mu.Lock()
	w, fresh := c.wire, c.config != nil && time.Since(c.configAt) < configFor
	c.mu.Unlock()
	if w == nil || fresh {
		return
	}
	var cfg config
	if err := w.ask(ctx, "server.getConfig", struct{}{}, &cfg); err != nil {
		c.login.Log.Warn().Err(err).Msg("Could not read the settings of T3 Code")
		return
	}
	c.mu.Lock()
	c.config, c.configAt = &cfg, time.Now()
	c.mu.Unlock()
}

// --- the list of threads -------------------------------------------------------------

func (c *client) takeAll(snap *shellSnapshot) {
	c.mu.Lock()
	for _, p := range snap.Projects {
		c.projects[p.ID] = p
	}
	there := map[string]bool{}
	c.mu.Unlock()
	for _, list := range [][]shellThread{snap.Threads, snap.Archived} {
		for i := range list {
			there[list[i].ID] = true
			c.take(&list[i])
		}
	}
	// Threads that were put away long ago are not in the list, and neither are those that were deleted.
	portals, err := c.conn.br.GetAllPortalsWithMXID(c.conn.br.BackgroundCtx)
	if err != nil {
		c.login.Log.Err(err).Msg("Could not list the chats")
		return
	}
	for _, p := range portals {
		if p.Receiver == c.login.ID && !there[string(p.ID)] && !p.Metadata.(*portalMetadata).Away {
			c.dropped(string(p.ID), false)
		}
	}
}

func (c *client) portalKey(id string) networkid.PortalKey {
	return networkid.PortalKey{ID: networkid.PortalID(id), Receiver: c.login.ID}
}

func (c *client) remove(id string) {
	c.mu.Lock()
	if t := c.threads[id]; t != nil && t.follow != nil {
		t.follow()
	}
	delete(c.threads, id)
	c.mu.Unlock()
	c.login.QueueRemoteEvent(&simplevent.ChatDelete{
		EventMeta: simplevent.EventMeta{Type: bridgev2.RemoteEventChatDelete, PortalKey: c.portalKey(id)},
		OnlyForMe: true,
	})
}

// dropped hears that a thread is no longer on the list. When it was not deleted, its chat stays.
func (c *client) dropped(id string, deleted bool) {
	if deleted {
		c.remove(id)
		return
	}
	portal, err := c.conn.br.GetExistingPortalByKey(c.conn.br.BackgroundCtx, c.portalKey(id))
	if err == nil && portal != nil {
		c.sync(&shellThread{ID: id, Title: portal.Name, Settled: "settled"}, true)
	}
}

// moment names what happened in a thread, so that its messages are only read when there can be new ones.
func (t *shellThread) moment() string {
	pending := ""
	if t.Pending != nil {
		pending = t.Pending.ID
	}
	return strings.Join([]string{t.LatestRun, fmt.Sprint(running(t.Status)), t.LastError, pending, fmt.Sprint(t.PlanReady)}, "|")
}

// take handles the news about one thread.
func (c *client) take(s *shellThread) {
	if !s.own() {
		return
	}
	if s.DeletedAt != nil {
		c.remove(s.ID)
		return
	}
	c.mu.Lock()
	t := c.threads[s.ID]
	if t == nil {
		t = &thread{passed: map[string]bool{}}
		c.threads[s.ID] = t
	}
	t.shell = *s
	var visited int64
	if s.VisitedAt != nil {
		visited = s.VisitedAt.UnixMilli()
	}
	told := fmt.Sprint(s.Title, "|", s.Model.Instance, "|", s.open(time.Now()), "|", s.PinnedAt != nil, "|", visited, "|", c.link.credentials().Scopes)
	changed := told != t.told
	t.told = told
	c.mu.Unlock()
	if changed {
		c.sync(s, false)
	} else {
		c.plan(s.ID)
	}
	c.showTyping(s.ID)
	c.tell(s.ID)
}

// sync brings the chat itself up to date: its name, and whether it is pinned or put away. Only a
// thread that is on the list in T3 Code gets a chat.
func (c *client) sync(s *shellThread, gone bool) {
	open := s.open(time.Now())
	info := c.chatInfo(s)
	meta := simplevent.EventMeta{
		Type: bridgev2.RemoteEventChatResync, PortalKey: c.portalKey(s.ID), CreatePortal: open, OnlyExisting: !open,
		PostHandleFunc: func(ctx context.Context, portal *bridgev2.Portal) { c.arrange(ctx, portal, s, open, gone) },
	}
	c.login.QueueRemoteEvent(&simplevent.ChatResync{
		EventMeta: meta, ChatInfo: info,
		CheckNeedsBackfillFunc: func(_ context.Context, latest *database.Message) (bool, error) { return latest == nil && !gone, nil },
	})
}

// arrange repeats a change of the place of a thread in T3 Code. What the person did in Atrium stays
// as long as nothing changes there.
func (c *client) arrange(ctx context.Context, portal *bridgev2.Portal, s *shellThread, open, gone bool) {
	if portal.MXID == "" {
		return
	}
	meta := portal.Metadata.(*portalMetadata)
	me := c.login.User.DoublePuppet(ctx)
	before := *meta
	tag := func(tag event.RoomTag, on bool) {
		if me == nil {
			return
		}
		if err := me.TagRoom(ctx, portal.MXID, tag, on); err != nil {
			c.login.Log.Warn().Err(err).Msg("Could not put a chat in its place")
		}
	}
	if meta.Away == open {
		meta.Away = !open
		tag(event.RoomTagLowPriority, !open)
	}
	if pinned := s.PinnedAt != nil; meta.Pinned != pinned && !gone {
		meta.Pinned = pinned
		tag(event.RoomTagFavourite, pinned)
	}
	if s.VisitedAt != nil && s.VisitedAt.UnixMilli() > meta.Visited {
		meta.Visited = s.VisitedAt.UnixMilli()
		at := *s.VisitedAt
		go c.login.QueueRemoteEvent(&simplevent.Receipt{
			EventMeta: simplevent.EventMeta{Type: bridgev2.RemoteEventReadReceipt, PortalKey: portal.PortalKey, Sender: c.me()},
			ReadUpTo:  at,
		})
	}
	if *meta != before {
		if err := portal.Save(ctx); err != nil {
			c.login.Log.Err(err).Msg("Could not save a chat")
		}
	}
	if !gone {
		c.plan(s.ID)
	}
}

func (c *client) me() bridgev2.EventSender {
	return bridgev2.EventSender{IsFromMe: true, Sender: networkid.UserID(c.login.ID), SenderLogin: c.login.ID}
}

// agent is the one who writes: a provider in T3 Code, such as Claude or Codex.
func (c *client) agent(instance string) bridgev2.EventSender {
	return bridgev2.EventSender{Sender: networkid.UserID(string(c.login.ID) + "/" + instance)}
}

func (c *client) agentName(instance string) string {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.config != nil {
		for _, p := range c.config.Providers {
			if p.Instance == instance && p.Name != "" {
				return p.Name
			}
		}
	}
	for prefix, name := range map[string]string{"claude": "Claude", "codex": "Codex", "cursor": "Cursor", "opencode": "OpenCode", "grok": "Grok"} {
		if strings.HasPrefix(strings.ToLower(instance), prefix) {
			return name
		}
	}
	return firstOf(instance, "Agent")
}

func (c *client) chatInfo(s *shellThread) *bridgev2.ChatInfo {
	members := []bridgev2.ChatMember{{EventSender: c.me(), Membership: event.MembershipJoin}}
	if s.Model.Instance != "" {
		name := c.agentName(s.Model.Instance)
		members = append(members, bridgev2.ChatMember{
			EventSender: c.agent(s.Model.Instance), Membership: event.MembershipJoin, UserInfo: &bridgev2.UserInfo{Name: &name, IsBot: ptr.Ptr(true)},
		})
	}
	info := &bridgev2.ChatInfo{
		Name: ptr.Ptr(firstOf(s.Title, "T3 Code")), Type: ptr.Ptr(database.RoomTypeDefault), CanBackfill: true,
	}
	if s.Model.Instance != "" {
		info.Members = &bridgev2.ChatMemberList{IsFull: true, TotalMemberCount: len(members), Members: members}
		need := 0
		if !c.link.credentials().can(scopeControl) {
			need = 50 // which nobody has here: the chat is only to read
		}
		info.Members.PowerLevels = &bridgev2.PowerLevelOverrides{EventsDefault: &need}
	}
	return info
}

func (c *client) IsThisUser(_ context.Context, id networkid.UserID) bool {
	return string(id) == string(c.login.ID)
}

func (c *client) GetChatInfo(_ context.Context, portal *bridgev2.Portal) (*bridgev2.ChatInfo, error) {
	c.mu.Lock()
	t := c.threads[string(portal.ID)]
	c.mu.Unlock()
	if t == nil {
		return nil, errors.New("T3 Code does not know this thread")
	}
	return c.chatInfo(&t.shell), nil
}

func (c *client) GetUserInfo(_ context.Context, ghost *bridgev2.Ghost) (*bridgev2.UserInfo, error) {
	_, instance, _ := strings.Cut(string(ghost.ID), "/")
	name := c.agentName(instance)
	return &bridgev2.UserInfo{Name: &name, IsBot: ptr.Ptr(true)}, nil
}

// --- the messages of a thread ---------------------------------------------------------

// plan has the messages of a thread read, when something happened since the last time.
func (c *client) plan(id string) {
	c.mu.Lock()
	defer c.mu.Unlock()
	t := c.threads[id]
	if t == nil || t.waiting || t.follow != nil || c.stop == nil || t.read == t.shell.moment() {
		return
	}
	t.waiting = true
	toRead, ctx := c.toRead, c.ctx
	time.AfterFunc(readAfter, func() {
		select {
		case toRead <- id:
		case <-ctx.Done():
		}
	})
}

// reader reads threads one after the other, so that a computer with many of them is not asked for
// everything at once.
func (c *client) reader(ctx context.Context, toRead chan string) {
	for {
		select {
		case <-ctx.Done():
			return
		case id := <-toRead:
			c.mu.Lock()
			t := c.threads[id]
			if t != nil {
				t.waiting = false
			}
			c.mu.Unlock()
			if t != nil {
				c.read(ctx, id)
			}
		}
	}
}

func (c *client) read(ctx context.Context, id string) {
	portal, err := c.conn.br.GetExistingPortalByKey(ctx, c.portalKey(id))
	if err != nil || portal == nil || portal.MXID == "" {
		return // the first messages come with the chat, see FetchMessages
	}
	c.mu.Lock()
	t := c.threads[id]
	if t == nil || t.follow != nil {
		c.mu.Unlock()
		return
	}
	moment := t.shell.moment()
	if t.read == "" {
		t.read = portal.Metadata.(*portalMetadata).Read
	}
	upToDate := t.read == moment
	c.mu.Unlock()
	if upToDate {
		return
	}
	snap, err := c.fetch(ctx, id)
	if err != nil {
		if ctx.Err() == nil {
			c.login.Log.Warn().Err(err).Msg("Could not read a thread")
		}
		return // the next change, or the next connection, tries again
	}
	c.absorb(id, &snap.Projection, moment)
	c.plan(id) // something may have happened while it was read
}

func (c *client) fetch(ctx context.Context, id string) (*threadSnapshot, error) {
	var snap threadSnapshot
	err := c.link.call(ctx, http.MethodGet, "/api/orchestration/threads/"+url.PathEscape(id)+"/bounded", nil, &snap)
	return &snap, err
}

// absorb passes on what is new in a thread. moment is what the thread was read up to.
func (c *client) absorb(id string, p *projection, moment string) {
	c.mu.Lock()
	t := c.threads[id]
	if t == nil {
		c.mu.Unlock()
		return
	}
	var fresh []line
	for _, l := range lines(p, &t.shell) {
		if !t.passed[l.id] {
			t.passed[l.id] = true
			fresh = append(fresh, l)
		}
	}
	t.detail, t.known, t.read = detailOf(p), true, moment
	ctx := c.ctx
	c.mu.Unlock()
	for _, l := range fresh {
		c.login.QueueRemoteEvent(&simplevent.PreConvertedMessage{
			EventMeta: simplevent.EventMeta{
				Type: bridgev2.RemoteEventMessage, PortalKey: c.portalKey(id), Sender: c.sender(&l), Timestamp: l.at,
			},
			ID: networkid.MessageID(l.id), Data: c.convert(ctx, id, &l),
		})
	}
	// After the messages, so that they are read again when Atrium stops before they are stored.
	c.login.QueueRemoteEvent(&simplevent.ChatInfoChange{
		EventMeta: simplevent.EventMeta{
			Type: bridgev2.RemoteEventChatInfoChange, PortalKey: c.portalKey(id), OnlyExisting: true,
			PostHandleFunc: func(ctx context.Context, portal *bridgev2.Portal) {
				if meta := portal.Metadata.(*portalMetadata); meta.Read != moment {
					meta.Read = moment
					if err := portal.Save(ctx); err != nil {
						c.login.Log.Err(err).Msg("Could not save a chat")
					}
				}
			},
		},
		ChatInfoChange: &bridgev2.ChatInfoChange{},
	})
	c.tell(id)
}

func (c *client) sender(l *line) bridgev2.EventSender {
	if l.agent == "" {
		return c.me()
	}
	return c.agent(l.agent)
}

// QuietKey marks a message that is no news. The app shows it, and does not count or announce it.
const QuietKey = "app.atrium.quiet"

func (c *client) convert(ctx context.Context, id string, l *line) *bridgev2.ConvertedMessage {
	out := &bridgev2.ConvertedMessage{}
	extra := map[string]any{}
	if l.quiet {
		extra[QuietKey] = true
	}
	if strings.TrimSpace(l.text) != "" {
		content := &event.MessageEventContent{MsgType: event.MsgText, Body: l.text}
		if html := rich(l.text); l.agent != "" {
			content.Format, content.FormattedBody = event.FormatHTML, html
		}
		if l.asks {
			content.Mentions = &event.Mentions{Room: true}
		}
		out.Parts = append(out.Parts, &bridgev2.ConvertedMessagePart{Type: event.EventMessage, Content: content, Extra: extra})
	}
	for i := range l.files {
		if part := c.filePart(ctx, &l.files[i]); part != nil {
			part.ID, part.Extra = networkid.PartID(l.files[i].ID), extra
			if len(out.Parts) == 0 {
				part.ID = ""
			}
			out.Parts = append(out.Parts, part)
		}
	}
	return out
}

// FetchMessages reads the history of a thread.
func (c *client) FetchMessages(ctx context.Context, p bridgev2.FetchMessagesParams) (*bridgev2.FetchMessagesResponse, error) {
	id := string(p.Portal.ID)
	c.mu.Lock()
	t := c.threads[id]
	if t == nil {
		t = &thread{passed: map[string]bool{}, shell: shellThread{ID: id}}
	}
	shell := t.shell
	c.mu.Unlock()
	out := &bridgev2.FetchMessagesResponse{Forward: p.Forward, AggressiveDeduplication: true}
	var list []line
	if p.Cursor == "" {
		snap, err := c.fetch(ctx, id)
		if err != nil {
			return nil, err
		}
		list = lines(&snap.Projection, &shell)
		moment := shell.moment()
		if p.Forward {
			// What the person has to see comes in as a new message after this, and not as history.
			all := len(list)
			list = slices.DeleteFunc(list, func(l line) bool { return l.asks || !l.quiet && l.agent != "" && time.Since(l.at) < stillNews })
			if len(list) < all {
				moment = ""
			}
		}
		out.HasMore, out.Cursor = snap.More && snap.Cursor != "", networkid.PaginationCursor(snap.Cursor)
		if p.Forward {
			c.mu.Lock()
			for _, l := range list {
				t.passed[l.id] = true
			}
			t.detail, t.known, t.read = detailOf(&snap.Projection), true, moment
			c.mu.Unlock()
			p.Portal.Metadata.(*portalMetadata).Read = moment
			out.UpdateBackfillTask, out.MarkRead = true, true
		}
	} else {
		var page historyPage
		path := "/api/orchestration/threads/" + url.PathEscape(id) + "/history?cursor=" + url.QueryEscape(string(p.Cursor))
		if err := c.link.call(ctx, http.MethodGet, path, nil, &page); err != nil {
			return nil, err
		}
		list = lines(page.projection(), &shell)
		out.HasMore, out.Cursor = page.More && page.Next != "" && page.Next != string(p.Cursor), networkid.PaginationCursor(page.Next)
	}
	for i := range list {
		l := &list[i]
		out.Messages = append(out.Messages, &bridgev2.BackfillMessage{
			ConvertedMessage: c.convert(ctx, id, l), Sender: c.sender(l), ID: networkid.MessageID(l.id), Timestamp: l.at,
		})
	}
	return out, nil
}

// projection makes a page of steps look like a thread.
func (h *historyPage) projection() *projection {
	p := &projection{}
	for i := range h.Items {
		it := h.Items[i].Item
		p.Items = append(p.Items, it)
		m := message{ID: it.Message, Run: it.Run, CreatedBy: it.CreatedBy, Text: it.Text, Attachments: it.Files, CreatedAt: it.UpdatedAt, UpdatedAt: it.UpdatedAt}
		if it.StartedAt != nil {
			m.CreatedAt = *it.StartedAt
		}
		switch it.Type {
		case "user_message":
			m.Role = "user"
		case "assistant_message":
			m.Role = "assistant"
		default:
			continue
		}
		p.Messages = append(p.Messages, m)
	}
	return p
}

// --- a chat that is open ----------------------------------------------------------------

// HandleMatrixViewingChat follows the thread that the person looks at, step by step.
func (c *client) HandleMatrixViewingChat(_ context.Context, msg *bridgev2.MatrixViewingChat) error {
	open := ""
	if msg.Portal != nil {
		open = string(msg.Portal.ID)
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.stop == nil {
		return nil
	}
	for id, t := range c.threads {
		switch {
		case id == open:
			if t.leave != nil {
				t.leave.Stop()
				t.leave = nil
			}
			if t.follow == nil {
				var ctx context.Context
				ctx, t.follow = context.WithCancel(c.ctx)
				go c.follow(ctx, id)
			}
		case t.follow != nil && t.leave == nil:
			t.leave = time.AfterFunc(followAfter, func() {
				c.mu.Lock()
				if t.follow != nil {
					t.follow()
				}
				t.follow, t.leave = nil, nil
				t.read = "?" // to read it once more: the last steps may not have come through
				c.mu.Unlock()
				c.plan(id)
			})
		}
	}
	return nil
}

func (c *client) follow(ctx context.Context, id string) {
	for ctx.Err() == nil {
		c.mu.Lock()
		w, log := c.wire, c.log
		c.mu.Unlock()
		if w != nil {
			var p projection
			_, err := w.stream(ctx, "orchestration.subscribeThread", map[string]any{
				"threadId": id, "eventLogId": log, "acceptBoundedSnapshot": true, "acceptTextDeltas": true,
			}, func(raw json.RawMessage) error {
				var it threadItem
				if json.Unmarshal(raw, &it) != nil {
					return nil
				}
				changed, ok := p.apply(&it)
				if !ok {
					return errGone // asking again starts with the whole thread
				}
				if changed {
					c.mu.Lock()
					moment := "?"
					if t := c.threads[id]; t != nil {
						moment = t.shell.moment()
					}
					c.mu.Unlock()
					c.absorb(id, &p, moment)
				}
				return nil
			})
			if ctx.Err() == nil {
				c.login.Log.Debug().Err(err).Msg("Following a thread ended")
			}
		}
		select {
		case <-ctx.Done():
		case <-time.After(retryFirst):
		}
	}
}

func (c *client) showTyping(id string) {
	c.mu.Lock()
	t := c.threads[id]
	if t == nil {
		c.mu.Unlock()
		return
	}
	busy := running(t.shell.Status) && t.shell.Pending == nil && t.shell.open(time.Now())
	was := !t.typing.IsZero()
	if !busy && !was || busy && time.Since(t.typing) < typingEvery-time.Second {
		c.mu.Unlock()
		return
	}
	t.typing = time.Time{}
	var left time.Duration
	if busy {
		t.typing, left = time.Now(), typingFor
	}
	agent := t.shell.Model.Instance
	c.mu.Unlock()
	c.login.QueueRemoteEvent(&simplevent.Typing{
		EventMeta: simplevent.EventMeta{Type: bridgev2.RemoteEventTyping, PortalKey: c.portalKey(id), Sender: c.agent(agent), OnlyExisting: true},
		Timeout:   left,
	})
}

func (c *client) keepTyping(ctx context.Context) {
	tick := time.NewTicker(typingEvery)
	defer tick.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-tick.C:
		}
		c.mu.Lock()
		var ids []string
		for id, t := range c.threads {
			if running(t.shell.Status) {
				ids = append(ids, id)
			}
		}
		c.mu.Unlock()
		for _, id := range ids {
			c.showTyping(id)
		}
	}
}

// tell says that the state of a thread changed, when that is so.
func (c *client) tell(id string) {
	c.mu.Lock()
	t := c.threads[id]
	if t == nil || c.conn.Changed == nil {
		c.mu.Unlock()
		return
	}
	raw, _ := json.Marshal(c.state(t))
	same := string(raw) == t.shown
	t.shown = string(raw)
	c.mu.Unlock()
	if same {
		return
	}
	portal, err := c.conn.br.GetExistingPortalByKey(c.conn.br.BackgroundCtx, c.portalKey(id))
	if err == nil && portal != nil && portal.MXID != "" {
		c.conn.Changed(portal)
	}
}

// state is what the app shows of a thread. The caller holds c.mu.
func (c *client) state(t *thread) *model.Coder {
	s := &t.shell
	p := c.projects[s.Project]
	out := &model.Coder{
		ThreadID: s.ID, EnvironmentID: string(c.login.ID), Project: p.Title, Branch: s.Branch, Error: s.LastError,
		Control: c.link.credentials().can(scopeControl), Settled: !s.open(time.Now()),
		Model: fromSelection(&s.Model), Access: s.RuntimeMode, Planning: s.Interaction == "plan",
		Queued: t.detail.queued, Held: t.detail.held, Delivery: model.CoderSteer,
	}
	if out.Queued == nil {
		out.Queued = []model.CoderQueued{}
	}
	if s.Pending != nil {
		// The list tells that an agent waits before the thread tells what for.
		if r := t.detail.request; r != nil && r.ID == s.Pending.ID {
			out.Request = r
			if s.Pending.UserOnly {
				out.Request = &model.CoderRequest{ID: r.ID, Kind: "elsewhere", Prompt: r.Prompt}
			}
		}
	}
	if s.PlanReady {
		out.Plan = t.detail.plan
	}
	switch s.Status {
	case "idle", "":
		out.Status = model.CoderIdle
	case "queued":
		// A message in the queue makes the thread queued as well, while the agent works on the one before.
		if s.ActiveRun != "" {
			out.Status = model.CoderWorking
			break
		}
		out.Status = model.CoderInLine
	case "failed":
		out.Status = model.CoderFailed
	case "interrupted", "cancelled":
		out.Status = model.CoderStopped
	case "completed", "rolled_back":
		out.Status = model.CoderDone
	default:
		out.Status = model.CoderWorking
	}
	if s.Pending != nil {
		out.Status = model.CoderWaiting
	}
	return out
}

func fromSelection(m *modelSelection) model.CoderModel {
	out := model.CoderModel{Provider: m.Instance, Model: m.Model}
	for _, o := range m.Options {
		out.Options = append(out.Options, model.CoderSelection(o))
	}
	return out
}

func toSelection(m *model.CoderModel) modelSelection {
	out := modelSelection{Instance: m.Provider, Model: m.Model}
	for _, o := range m.Options {
		out.Options = append(out.Options, selection(o))
	}
	return out
}
