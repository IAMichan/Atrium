package bridges

import (
	"context"
	"testing"
	"time"

	"maunium.net/go/mautrix/bridgev2"
	"maunium.net/go/mautrix/id"

	"github.com/IAMichan/atrium/core/internal/model"
)

func startPhone(t *testing.T) (*Manager, *fakeClient, *model.Chat, func() int) {
	t.Helper()
	oldPause, oldRest, oldBack := historyPause, historyRest, historyBack
	historyPause, historyRest, historyBack = func() time.Duration { return time.Millisecond }, 5*time.Millisecond, 5*time.Millisecond
	t.Cleanup(func() { historyPause, historyRest, historyBack = oldPause, oldRest, oldBack })
	net := &fakeNetwork{}
	m, st, client, _ := startConnector(t, Connector{Network: "signal", HistoryOnPhone: true, New: func() (bridgev2.NetworkConnector, error) { return net, nil }}, net)
	chat := openChat(t, st, client, "bob")
	return m, client, chat, func() int {
		n, _ := st.CountMessages(context.Background(), chat.ID)
		return n
	}
}

func TestTheWholeHistoryComesIn(t *testing.T) {
	m, client, chat, count := startPhone(t)
	ctx := context.Background()
	pages := bridgeConfig().Backfill.Queue.MaxBatches*2 + 3
	client.mu.Lock()
	client.older = pages
	client.mu.Unlock()
	if st, err := m.HistoryImport(ctx); err != nil || st.State != model.HistoryIdle || st.Chats != 1 || st.Done != 0 {
		t.Fatalf("before: %+v %v", st, err)
	}
	if err := m.SetHistoryImport(ctx, true, true); err != nil {
		t.Fatal(err)
	}
	st := eventually(t, "the end", func() (model.HistoryImport, bool) {
		st, _ := m.HistoryImport(ctx)
		return st, st.State == model.HistoryDone
	})
	if count() != pages+1 || st.Done != 1 || st.Messages != pages+1 {
		t.Errorf("%d messages, %+v", count(), st)
	}
	if flag, _ := m.store.CoreState(ctx, historyFlag); flag != "" {
		t.Error("it would start again after a restart")
	}
	if more, err := m.LoadHistory(ctx, chat); more || err != nil {
		t.Errorf("after the end: %v %v", more, err)
	}
}

func TestWhatIsHereNeedsNoPhone(t *testing.T) {
	m, client, chat, count := startPhone(t)
	ctx := context.Background()
	client.mu.Lock()
	client.older = 3
	client.mu.Unlock()
	nb, err := m.net(chat.Network)
	if err != nil {
		t.Fatal(err)
	}
	m.importChats(ctx, nb, []*model.Chat{chat}, false)
	if count() != 1 {
		t.Fatalf("it asked the phone: %d messages", count())
	}
	portal, err := nb.br.GetPortalByMXID(ctx, id.RoomID(chat.RoomID))
	if err != nil {
		t.Fatal(err)
	}
	for _, q := range []string{`CREATE TABLE whatsapp_history_sync_message (chat_jid TEXT)`, `INSERT INTO whatsapp_history_sync_message VALUES ('` + string(portal.ID) + `')`} {
		if _, err = nb.db.Exec(ctx, q); err != nil {
			t.Fatal(err)
		}
	}
	m.importChats(ctx, nb, []*model.Chat{chat}, false)
	if count() != 4 {
		t.Errorf("%d messages, want all 4", count())
	}
}

func TestThePhoneIsOnlyAskedAfterAYes(t *testing.T) {
	m, client, _, count := startPhone(t)
	ctx := context.Background()
	client.mu.Lock()
	client.older = 3
	client.mu.Unlock()
	if err := m.SetHistoryImport(ctx, true, false); err != nil {
		t.Fatal(err)
	}
	eventually(t, "the end of the local import", func() (bool, bool) {
		st, _ := m.HistoryImport(ctx)
		return true, st.State == model.HistoryIdle
	})
	if flag, _ := m.store.CoreState(ctx, historyFlag); count() != 1 || flag != "" {
		t.Errorf("%d messages, flag %q", count(), flag)
	}
}

func TestTheImportGoesOnAfterARestart(t *testing.T) {
	m, client, _, count := startPhone(t)
	ctx := context.Background()
	if err := m.store.SetCoreState(ctx, historyFlag, historyAll); err != nil {
		t.Fatal(err)
	}
	client.mu.Lock()
	client.older = 3
	client.mu.Unlock()
	m.resumeHistoryImport(ctx)
	eventually(t, "the messages", func() (bool, bool) { return true, count() == 4 })
}

func TestTheImportCanBeStopped(t *testing.T) {
	m, client, _, _ := startPhone(t)
	ctx := context.Background()
	historyPause = func() time.Duration { return time.Hour }
	client.mu.Lock()
	client.older = 1000
	client.mu.Unlock()
	if err := m.SetHistoryImport(ctx, true, true); err != nil {
		t.Fatal(err)
	}
	if err := m.SetHistoryImport(ctx, false, false); err != nil {
		t.Fatal(err)
	}
	eventually(t, "it to stop", func() (bool, bool) {
		st, _ := m.HistoryImport(ctx)
		return true, st.State == model.HistoryIdle
	})
	if flag, _ := m.store.CoreState(ctx, historyFlag); flag != "" {
		t.Error("a stopped import would go on after a restart")
	}
}

func TestOldFilesWaitForEyes(t *testing.T) {
	atts := func() []model.Attachment {
		return []model.Attachment{{State: model.MediaQueued}, {ID: "x"}}
	}
	old, fresh := atts(), atts()
	waitForEyes(old, time.Now().Add(-laterAge-time.Hour).UnixMilli())
	waitForEyes(fresh, time.Now().UnixMilli())
	if old[0].State != model.MediaOnDemand || old[1].State != "" || fresh[0].State != model.MediaQueued {
		t.Errorf("old %+v, fresh %+v", old, fresh)
	}
}
