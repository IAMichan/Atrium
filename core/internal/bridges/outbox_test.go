package bridges

import (
	"context"
	"errors"
	"fmt"
	"net"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"go.mau.fi/whatsmeow"
	"go.mau.fi/whatsmeow/socket"
	"maunium.net/go/mautrix/bridgev2"
	"maunium.net/go/mautrix/bridgev2/networkid"
	"maunium.net/go/mautrix/bridgev2/status"
	"maunium.net/go/mautrix/id"

	"github.com/IAMichan/atrium/core/internal/model"
	"github.com/IAMichan/atrium/core/internal/store"
)

var errLineLost = errors.New("the line was lost")

// lineNet is a network with a connection that can be away, dead or fine.
type lineNet struct {
	*fakeClient
	isUp, isAlive  atomic.Bool
	asked, renewed atomic.Int32
	prepared       atomic.Int32
	mu             sync.Mutex
	hanging        chan struct{} // closed by reset; a message on a dead line waits for it
	failNext       []error
	seen           []string // the event IDs the network got
}

func (c *lineNet) up() bool                   { return c.isUp.Load() }
func (c *lineNet) alive(context.Context) bool { c.asked.Add(1); return c.isAlive.Load() }
func (c *lineNet) lost(err error) bool        { return errors.Is(err, errLineLost) }
func (c *lineNet) prepare(context.Context, networkid.PortalID) error {
	c.prepared.Add(1)
	return nil
}
func (c *lineNet) reset() {
	c.renewed.Add(1)
	c.isAlive.Store(true)
	c.mu.Lock()
	defer c.mu.Unlock()
	close(c.hanging)
	c.hanging = make(chan struct{})
}

func (c *lineNet) HandleMatrixMessage(ctx context.Context, msg *bridgev2.MatrixMessage) (*bridgev2.MatrixMessageResponse, error) {
	c.mu.Lock()
	hanging := c.hanging
	c.seen = append(c.seen, string(msg.Event.ID))
	var err error
	if len(c.failNext) > 0 {
		err, c.failNext = c.failNext[0], c.failNext[1:]
	}
	c.mu.Unlock()
	if err != nil {
		return nil, err
	}
	if !c.isAlive.Load() {
		<-hanging
		return nil, errLineLost
	}
	return c.fakeClient.HandleMatrixMessage(ctx, msg)
}

func (c *lineNet) texts() []string {
	c.fakeClient.mu.Lock()
	defer c.fakeClient.mu.Unlock()
	return slices.Clone(c.sent)
}

func startLine(t *testing.T) (*Manager, *store.Store, *lineNet, *model.Chat) {
	t.Helper()
	m, st, slow, chat := startSlow(t)
	c := &lineNet{fakeClient: slow.fakeClient, hanging: make(chan struct{})}
	c.isUp.Store(true)
	c.isAlive.Store(true)
	c.login.Client = c
	oldLine, oldWatch, oldAgain := lineOf, watchAfter, againAfter
	againAfter = 50 * time.Millisecond
	lineOf = func(client bridgev2.NetworkAPI) line {
		if l, ok := client.(line); ok {
			return l
		}
		return nil
	}
	watchAfter = []time.Duration{50 * time.Millisecond, 50 * time.Millisecond}
	t.Cleanup(func() {
		m.Stop()
		time.Sleep(50 * time.Millisecond) // the watchers end
		lineOf, watchAfter, againAfter = oldLine, oldWatch, oldAgain
	})
	return m, st, c, chat
}

func sendText(t *testing.T, m *Manager, chat *model.Chat, text string) *model.Message {
	t.Helper()
	msg, err := m.SendText(context.Background(), chat, model.Outgoing{Text: text})
	if err != nil {
		t.Fatal(err)
	}
	return msg
}

func waitStatus(t *testing.T, st *store.Store, msgID, want string) *model.Message {
	t.Helper()
	return eventually(t, "status "+want, func() (*model.Message, bool) {
		got, err := st.GetMessage(context.Background(), msgID)
		return got, err == nil && got.Status == want
	})
}

func TestADeadConnectionIsRenewedAndTheMessageGoesAgain(t *testing.T) {
	m, st, c, chat := startLine(t)
	c.isAlive.Store(false)
	msg := sendText(t, m, chat, "Hi")
	waitStatus(t, st, msg.ID, model.StatusSent)
	if c.renewed.Load() != 1 {
		t.Errorf("renewed %d times, want 1", c.renewed.Load())
	}
	if got := c.texts(); !slices.Equal(got, []string{"Hi"}) {
		t.Errorf("the network accepted %v", got)
	}
	if len(c.seen) != 2 || c.seen[0] != c.seen[1] {
		t.Errorf("both attempts must have the same ID, got %v", c.seen)
	}
}

func TestASlowNetworkIsNotDisconnected(t *testing.T) {
	m, st, c, chat := startLine(t)
	slow := &slowSender{lineNet: c, delay: 300 * time.Millisecond}
	c.login.Client = slow
	msg := sendText(t, m, chat, "Hi")
	waitStatus(t, st, msg.ID, model.StatusSent)
	if c.asked.Load() == 0 || c.renewed.Load() != 0 {
		t.Errorf("asked %d times and renewed %d times, want a question and no renewal", c.asked.Load(), c.renewed.Load())
	}
}

type slowSender struct {
	*lineNet
	delay time.Duration
}

func (c *slowSender) HandleMatrixMessage(ctx context.Context, msg *bridgev2.MatrixMessage) (*bridgev2.MatrixMessageResponse, error) {
	time.Sleep(c.delay)
	return c.lineNet.HandleMatrixMessage(ctx, msg)
}

func TestMessagesWaitForTheConnectionInOrder(t *testing.T) {
	m, st, c, chat := startLine(t)
	c.isUp.Store(false)
	first, gone, last := sendText(t, m, chat, "one"), sendText(t, m, chat, "two"), sendText(t, m, chat, "three")
	if err := m.Delete(context.Background(), chat, gone); err != nil {
		t.Fatal(err)
	}
	time.Sleep(300 * time.Millisecond)
	if got := c.texts(); len(got) != 0 {
		t.Fatalf("sent %v without a connection", got)
	}
	if got, _ := st.GetMessage(context.Background(), first.ID); got.Status != model.StatusPending {
		t.Fatalf("status %s while waiting, want pending", got.Status)
	}
	c.isUp.Store(true)
	waitStatus(t, st, last.ID, model.StatusSent)
	if got := c.texts(); !slices.Equal(got, []string{"one", "three"}) {
		t.Errorf("the network got %v, want one and three", got)
	}
}

func TestAMessageThatMayHaveArrivedIsNotDroppedWhenDeleted(t *testing.T) {
	m, st, c, chat := startLine(t)
	againAfter = 200 * time.Millisecond
	c.failNext = []error{errLineLost}
	msg := sendText(t, m, chat, "Hi")
	eventually(t, "the first attempt", func() (bool, bool) { c.mu.Lock(); defer c.mu.Unlock(); return true, len(c.seen) == 1 })
	if err := m.Delete(context.Background(), chat, msg); err != nil {
		t.Fatal(err)
	}
	// The bridge has to know the message, or the delete goes nowhere.
	eventually(t, "the second attempt", func() (bool, bool) { return true, len(c.texts()) == 1 })
	if got := waitStatus(t, st, msg.ID, model.StatusSent); !got.Deleted {
		t.Error("the message came back")
	}
}

func TestMessagesFromBeforeTheStartFail(t *testing.T) {
	m, st, c, chat := startLine(t)
	c.isUp.Store(false)
	msg := sendText(t, m, chat, "Hi")
	m.failLeftovers(context.Background(), msg.Timestamp)
	if got, _ := st.GetMessage(context.Background(), msg.ID); got.Status != model.StatusPending {
		t.Errorf("a new message got %s", got.Status)
	}
	m.failLeftovers(context.Background(), msg.Timestamp+1)
	if got, _ := st.GetMessage(context.Background(), msg.ID); got.Status != model.StatusFailed {
		t.Errorf("an old message stayed %s", got.Status)
	}
}

func TestASignedOutAccountDoesNotKeepMessagesWaiting(t *testing.T) {
	m, st, c, chat := startLine(t)
	c.login.BridgeState.Send(status.BridgeState{StateEvent: status.StateBadCredentials})
	c.isUp.Store(false)
	eventually(t, "the state", func() (bool, bool) { return true, signedOut(c.login) })
	c.failNext = []error{bridgev2.ErrNotLoggedIn}
	waitStatus(t, st, sendText(t, m, chat, "Hi").ID, model.StatusFailed)
}

func TestTryAgain(t *testing.T) {
	m, st, c, chat := startLine(t)
	ctx := context.Background()
	c.failNext = []error{errors.New("no"), errors.New("no")}
	msg, err := m.SendText(ctx, chat, model.Outgoing{Text: "Hi *Bob*", TxnID: "txn"})
	if err != nil {
		t.Fatal(err)
	}
	failed := waitStatus(t, st, msg.ID, model.StatusFailed)

	// The same request again does it, as an app does that lost the answer.
	if _, err = m.SendText(ctx, chat, model.Outgoing{Text: "Hi *Bob*", TxnID: "txn"}); err != nil {
		t.Fatal(err)
	}
	eventually(t, "the second attempt", func() (bool, bool) { c.mu.Lock(); defer c.mu.Unlock(); return true, len(c.seen) == 2 })
	failed = waitStatus(t, st, failed.ID, model.StatusFailed)

	// After a restart there is only what is stored.
	m.out.mu.Lock()
	clear(m.out.failed)
	m.out.mu.Unlock()
	again, err := m.Resend(ctx, chat, failed)
	if err != nil || again.Status != model.StatusPending || again.ID != msg.ID {
		t.Fatalf("got %+v, %v", again, err)
	}
	sent := waitStatus(t, st, msg.ID, model.StatusSent)
	if got := c.texts(); len(got) != 1 {
		t.Errorf("the network got %v, want one message", got)
	}
	// What was sent is left alone.
	if _, err = m.Resend(ctx, chat, sent); err != nil {
		t.Fatal(err)
	}
	time.Sleep(100 * time.Millisecond)
	if got := c.texts(); len(got) != 1 {
		t.Errorf("a sent message went again: %v", got)
	}
}

func TestRebuild(t *testing.T) {
	for name, msg := range map[string]*model.Message{
		"m.text":     {Text: "Hi", ReplyTo: &model.ReplyRef{ID: "mq"}},
		"m.audio":    {Attachments: []model.Attachment{{ID: "a", Kind: "audio", Voice: true, Name: "voice.ogg"}}},
		"m.location": {Location: &model.Location{Lat: 1, Lng: 2}},
	} {
		evt := rebuild(msg)
		if evt == nil {
			t.Errorf("%s: nothing", name)
			continue
		}
		if got := string(evt.Content.AsMessage().MsgType); got != name {
			t.Errorf("got %s, want %s", got, name)
		}
	}
	if got := rebuild(&model.Message{Text: "Hi", ReplyTo: &model.ReplyRef{ID: "mq"}}).Content.AsMessage().RelatesTo.GetReplyTo(); got != "$q" {
		t.Errorf("reply to %q", got)
	}
	html := rebuild(&model.Message{Text: "@Bob", HTML: `<a href="https://matrix.to/#/@bob:x">@Bob</a>`}).Content.AsMessage()
	if !slices.Equal(html.Mentions.UserIDs, []id.UserID{"@bob:x"}) {
		t.Errorf("mentions %v", html.Mentions.UserIDs)
	}
	if poll := rebuild(&model.Message{Poll: &model.Poll{Question: "?", Options: []model.PollOption{{Text: "a"}}}}); poll == nil || !isMessage(poll.Type) {
		t.Error("no poll")
	}
	if rebuild(&model.Message{}) != nil {
		t.Error("something out of nothing")
	}
}

func TestPrepareTriesTheConnectionOnce(t *testing.T) {
	m, _, c, chat := startLine(t)
	c.isAlive.Store(false)
	for range 3 {
		m.Prepare(chat)
	}
	eventually(t, "the chat to be prepared", func() (bool, bool) { return true, c.prepared.Load() == 1 })
	if c.asked.Load() != 1 || c.renewed.Load() != 1 {
		t.Errorf("asked %d, renewed %d, want 1 and 1", c.asked.Load(), c.renewed.Load())
	}
}

func TestMessageIDs(t *testing.T) {
	for _, network := range []string{"whatsapp", "signal"} {
		evtID := newMessageID(network)
		msgID := MessageIDFromEvent(evtID)
		if EventIDFromMessage(msgID) != evtID || strings.ContainsAny(msgID, "/:$") {
			t.Errorf("%s: %s became %s", network, evtID, msgID)
		}
	}
	if got := string(newMessageID("whatsapp")); !strings.HasPrefix(got, "~txn:network:"+whatsmeow.WebMessageIDPrefix) || len(got) != len("~txn:network:")+22 {
		t.Errorf("not an ID WhatsApp takes: %s", got)
	}
}

func TestWhatsAppErrorsOfALostConnection(t *testing.T) {
	l := waLine{}
	for _, err := range []error{whatsmeow.ErrNotConnected, whatsmeow.ErrIQTimedOut, &whatsmeow.DisconnectedError{Action: "message send"},
		socket.ErrSocketClosed, fmt.Errorf("failed to write: %w", context.Canceled), &net.OpError{Op: "dial", Err: errors.New("unreachable")}} {
		if !l.lost(bridgev2.WrapErrorInStatus(err)) {
			t.Errorf("%v is a lost connection", err)
		}
	}
	if l.lost(errors.New("not a member")) {
		t.Error("a refusal is not a lost connection")
	}
}

func TestSlowSendsAreNotedWithoutContent(t *testing.T) {
	m := &Manager{dataDir: t.TempDir()}
	path := filepath.Join(m.dataDir, slowLogName)
	m.noteSlow(slowSend{Network: "whatsapp", Took: time.Second})
	if _, err := os.Stat(path); err == nil {
		t.Error("a quick one was noted")
	}
	m.noteSlow(slowSend{Network: "whatsapp", Chat: "dm", Type: "m.room.message", Took: 44 * time.Second, Resets: 1, Sent: true})
	raw, err := os.ReadFile(path)
	if err != nil || !strings.Contains(string(raw), `"took_ms":44000`) {
		t.Errorf("%s %v", raw, err)
	}

	dump := "goroutine 7 [select]:\ngo.mau.fi/whatsmeow.(*Client).sendIQ(0xc0, {\"secret\"})\n\t/x/request.go:1\n" +
		"maunium.net/go/mautrix/bridgev2.(*Portal).handleMatrixMessage(0xc1)\n\t/x/portal.go:2\n\ngoroutine 8 [running]:\nmain.main()\n"
	if got, want := sendingIn(dump), "whatsmeow.(*Client).sendIQ < bridgev2.(*Portal).handleMatrixMessage"; got != want {
		t.Errorf("got %q, want %q", got, want)
	}
}
