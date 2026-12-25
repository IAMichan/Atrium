package bridges

import (
	"context"
	"sync"
	"testing"
	"time"

	"maunium.net/go/mautrix/bridgev2"
	"maunium.net/go/mautrix/bridgev2/networkid"

	"github.com/IAMichan/atrium/core/internal/store"
)

// A chat that changes while it is being brought up to date is looked at again: what was read before
// the change must not stay.
func TestAChangeDuringAnUpdateIsNotLost(t *testing.T) {
	hasCommunities["signal"] = true // as WhatsApp: there an update also takes away a photo that is gone
	t.Cleanup(func() { delete(hasCommunities, "signal") })
	m, _, client, _ := startLater(t)
	ctx := context.Background()
	nb, err := m.net("signal")
	if err != nil {
		t.Fatal(err)
	}
	group, err := client.login.Bridge.GetPortalByKey(ctx, networkid.PortalKey{ID: "team", Receiver: client.login.ID})
	if err != nil {
		t.Fatal(err)
	}
	if err = group.CreateMatrixRoom(ctx, client.login, client.chatInfo("team")); err != nil {
		t.Fatal(err)
	}
	setPhoto := func(photo *bridgev2.Avatar) {
		group.UpdateInfo(ctx, &bridgev2.ChatInfo{Avatar: photo}, client.login, nil, time.Time{})
	}
	photo := func() string {
		chat, err := m.store.GetChat(ctx, store.ChatIDFromRoom(string(group.MXID)))
		if err != nil {
			t.Fatal(err)
		}
		return chat.AvatarURL
	}
	quiet := func() (bool, bool) {
		nb.mx.resolveMu.Lock()
		defer nb.mx.resolveMu.Unlock()
		return true, len(nb.mx.resolving) == 0
	}
	setPhoto(&bridgev2.Avatar{ID: "photo", Get: func(context.Context) ([]byte, error) { return []byte("\x89PNG\r\n\x1a\n photo"), nil }})
	eventually(t, "nothing to update", quiet)
	if photo() == "" {
		t.Fatal("no photo")
	}

	// The update has read the photo when it asks what the chat can do. It waits there for the change.
	reached, goOn := make(chan struct{}), make(chan struct{})
	var once sync.Once
	client.mu.Lock()
	client.onCaps = func() {
		first := false
		once.Do(func() { first = true })
		if first {
			close(reached)
			<-goOn
		}
	}
	client.mu.Unlock()
	nb.mx.queueResolve(group.MXID)
	<-reached
	setPhoto(&bridgev2.Avatar{ID: "remove", Remove: true})
	close(goOn)
	eventually(t, "nothing to update", quiet)
	if got := photo(); got != "" {
		t.Fatalf("the photo that was removed came back: %s", got)
	}
}
