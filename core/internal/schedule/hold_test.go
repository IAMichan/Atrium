package schedule

import (
	"context"
	"path/filepath"
	"testing"
	"time"

	"github.com/rs/zerolog"

	"github.com/IAMichan/atrium/core/internal/events"
	"github.com/IAMichan/atrium/core/internal/model"
	"github.com/IAMichan/atrium/core/internal/store"
)

func holdSetup(t *testing.T, state string) (*store.Store, *Scheduler, *fakeSender, string) {
	t.Helper()
	ctx := context.Background()
	st, err := store.Open(ctx, filepath.Join(t.TempDir(), "test.db"), events.NewHub())
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = st.Close() })
	if _, err = st.UpsertAccount(ctx, "a", store.AccountPatch{Network: "signal", State: state}); err != nil {
		t.Fatal(err)
	}
	c, err := st.ResolveChat(ctx, "!r:x", store.ChatMeta{AccountID: "a", Network: "signal", Kind: "group", Title: "Team"})
	if err != nil {
		t.Fatal(err)
	}
	at := time.Now().Add(-time.Hour).UnixMilli()
	for _, m := range []model.Scheduled{
		{ID: "nudge", ChatID: c.ID, Text: "nudge", SendAt: at, CancelOnReply: true},
		{ID: "plain", ChatID: c.ID, Text: "plain", SendAt: at},
	} {
		if _, err = st.AddScheduled(ctx, m); err != nil {
			t.Fatal(err)
		}
	}
	if _, err = st.SaveReminder(ctx, model.Reminder{ID: "r", ChatID: c.ID, At: at, IfNoReply: true}); err != nil {
		t.Fatal(err)
	}
	sender := &fakeSender{sent: make(chan string, 4)}
	return st, New(zerolog.Nop(), st, sender), sender, c.ID
}

// The computer was off when "send this if nobody answers" came due. Somebody did answer in that
// time, and that message arrives only after the account is connected again.
func TestWhatWaitsForAnAnswerWaitsForTheMissedMessages(t *testing.T) {
	ctx := context.Background()
	st, s, sender, chat := holdSetup(t, model.StateConnecting)
	s.tick(ctx)
	if got := <-sender.sent; got != "plain" || len(sender.sent) != 0 {
		t.Fatalf("sent %q first and %d more, want only the message without a condition", got, len(sender.sent))
	}
	if wait := s.untilNext(ctx); wait < time.Second {
		t.Errorf("looks again after %v while it waits", wait)
	}
	if _, err := st.UpsertAccount(ctx, "a", store.AccountPatch{State: model.StateConnected}); err != nil {
		t.Fatal(err)
	}
	s.tick(ctx)
	if _, err := st.InsertMessage(ctx, store.NewMessage{ChatID: chat, SenderID: "bob",
		Kind: "text", Text: "yes", Timestamp: time.Now().UnixMilli(), CountUnread: true}); err != nil {
		t.Fatal(err)
	}
	s.settle = 0
	s.tick(ctx)
	if len(sender.sent) != 0 {
		t.Errorf("%q was sent although there was an answer", <-sender.sent)
	}
	if l, _ := st.ListReminders(ctx); len(l) != 0 {
		t.Errorf("the reminder is still there: %+v", l)
	}
}

func TestWhatWaitsForAnAnswerGoesWhenThereIsNone(t *testing.T) {
	ctx := context.Background()
	_, s, sender, _ := holdSetup(t, model.StateConnected)
	s.tick(ctx)
	<-sender.sent
	s.settle = 0
	s.tick(ctx)
	if len(sender.sent) != 1 {
		t.Error("it was not sent after the connection stood for a while")
	}

	_, s, sender, _ = holdSetup(t, model.StateTransientDisconnect)
	s.since = time.Now().Add(-patience - time.Second)
	s.tick(ctx)
	if len(sender.sent) != 2 {
		t.Errorf("%d of 2 were sent after the longest wait", len(sender.sent))
	}
}

// The window that asked to send now is closed while the network is busy with it.
func TestASentMessageLeavesTheListWhenTheRequestEnds(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	st, s, _, _ := holdSetup(t, model.StateConnected)
	s.send = endingSender{cancel}
	m, err := st.GetScheduled(ctx, "plain")
	if err != nil {
		t.Fatal(err)
	}
	if _, err = s.SendNow(ctx, m); err != nil {
		t.Fatal(err)
	}
	if left, _ := st.GetScheduled(context.Background(), "plain"); left != nil {
		t.Errorf("a message that was sent is still on the list: %q", left.Error)
	}
}

type endingSender struct{ end context.CancelFunc }

func (e endingSender) SendText(_ context.Context, _ *model.Chat, out model.Outgoing) (*model.Message, error) {
	e.end()
	return &model.Message{Text: out.Text}, nil
}
