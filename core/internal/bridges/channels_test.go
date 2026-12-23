package bridges

import (
	"context"
	"errors"
	"testing"
	"time"

	"go.mau.fi/mautrix-telegram/pkg/connector"
	"go.mau.fi/whatsmeow"
	"go.mau.fi/whatsmeow/proto/waE2E"
	"go.mau.fi/whatsmeow/types"
	"go.mau.fi/whatsmeow/types/events"
	"maunium.net/go/mautrix/bridgev2"
	"maunium.net/go/mautrix/bridgev2/database"
	"maunium.net/go/mautrix/bridgev2/networkid"
)

func TestIsChannel(t *testing.T) {
	for _, c := range []struct {
		network, id string
		meta        any
		want        bool
	}{
		{"whatsapp", "120363000000000001@newsletter", nil, true},
		{"whatsapp", "120363000000000001@g.us", nil, false},
		{"whatsapp", "status@broadcast", nil, false},
		{"telegram", "channel:12", &connector.PortalMetadata{}, true},
		{"telegram", "channel:12", &connector.PortalMetadata{IsSuperGroup: true}, false},
		{"telegram", "channel:12:3", &connector.PortalMetadata{}, false},
		{"telegram", "chat:12", &connector.PortalMetadata{}, false},
		{"slack", "x@newsletter", nil, false},
	} {
		p := &bridgev2.Portal{Portal: &database.Portal{PortalKey: networkid.PortalKey{ID: networkid.PortalID(c.id)}, Metadata: c.meta}}
		if got := isChannel(c.network, p); got != c.want {
			t.Errorf("%s %s: channel = %v", c.network, c.id, got)
		}
	}
}

type fakeChannels struct {
	list  []*types.NewsletterMetadata
	posts map[types.JID][]*types.NewsletterMessage
}

func (f fakeChannels) GetSubscribedNewsletters(context.Context) ([]*types.NewsletterMetadata, error) {
	return f.list, nil
}

func (f fakeChannels) GetNewsletterMessages(_ context.Context, jid types.JID, _ *whatsmeow.GetNewsletterMessagesParams) ([]*types.NewsletterMessage, error) {
	posts, ok := f.posts[jid]
	if !ok {
		return nil, errors.New("no answer")
	}
	return posts, nil
}

func TestImportChannels(t *testing.T) {
	silent, news := types.NewJID("1", types.NewsletterServer), types.NewJID("2", types.NewsletterServer)
	text := func(s string) *waE2E.Message { return &waE2E.Message{Conversation: &s} }
	at := time.Now()
	src := fakeChannels{
		list: []*types.NewsletterMetadata{{ID: silent}, nil, {ID: news}},
		posts: map[types.JID][]*types.NewsletterMessage{news: {
			{MessageID: "b", Timestamp: at, Message: text("second")},
			{MessageID: "gone", Timestamp: at},
			{MessageID: "a", Timestamp: at.Add(-time.Hour), Message: text("first")},
		}},
	}
	var joined, posts []string
	err := importChannels(context.Background(), src, func(evt any) {
		switch e := evt.(type) {
		case *events.NewsletterJoin:
			joined = append(joined, e.ID.User)
		case *events.Message:
			if e.Info.Chat != news || e.Info.Sender != news {
				t.Errorf("post in %s from %s", e.Info.Chat, e.Info.Sender)
			}
			posts = append(posts, e.Message.GetConversation())
		}
	}, 0)
	if err == nil {
		t.Error("a channel that does not answer went by without a word")
	}
	if len(joined) != 2 || len(posts) != 2 || posts[0] != "first" || posts[1] != "second" {
		t.Errorf("channels %v, posts %v", joined, posts)
	}
}
