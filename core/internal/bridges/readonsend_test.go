package bridges

import (
	"context"
	"testing"
	"time"

	"maunium.net/go/mautrix/bridgev2"

	"github.com/IAMichan/atrium/core/internal/model"
	"github.com/IAMichan/atrium/core/internal/store"
)

func TestNoConnectorSaysReadByItself(t *testing.T) {
	for _, c := range registry {
		nc, err := c.New()
		if err != nil {
			t.Fatal(err)
		}
		if nc.GetCapabilities().ImplicitReadReceipts {
			t.Errorf("%s tells that a chat was read whenever something is sent, also when it is read privately", c.Network)
		}
	}
}

func TestAnAnswerOnlySaysReadWhenTheChatIsNotPrivate(t *testing.T) {
	net := &fakeNetwork{}
	m, st, client, _ := startConnector(t, Connector{
		Network: "signal", ReadsOnSend: true, New: func() (bridgev2.NetworkConnector, error) { return net, nil },
	}, net)
	client.receive("bob", "bob", "in-1", "Hello")
	chat := eventually(t, "the chat", func() (*model.Chat, bool) {
		chats, _, err := st.ListChats(context.Background(), store.ChatFilter{})
		if err != nil || len(chats) != 1 || chats[0].LastMessage == nil {
			return nil, false
		}
		return chats[0], true
	})
	bridgeKnows(t, st, client, chat)
	slow := &slowNet{fakeClient: client}
	client.login.Client = slow

	private, asked := true, make(chan struct{}, 10)
	m.Private = func(_ context.Context, c *model.Chat) bool {
		defer func() { asked <- struct{}{} }()
		return private && c.ID == chat.ID
	}
	sendQuickly(t, m, st, chat)
	<-asked
	time.Sleep(200 * time.Millisecond)
	if n := slow.receipts(); n != 0 {
		t.Fatalf("a private chat sent %d receipts", n)
	}
	private = false
	sendQuickly(t, m, st, chat)
	eventually(t, "the receipt", func() (bool, bool) { return true, slow.receipts() == 1 })
}
