package bridges

import (
	"bytes"
	"context"
	"errors"
	"image"
	"image/jpeg"
	"slices"
	"testing"
	"time"

	"maunium.net/go/mautrix/event"

	"github.com/IAMichan/atrium/core/internal/linkcard"
	"github.com/IAMichan/atrium/core/internal/model"
)

func stubCard(t *testing.T, fetch func(context.Context, string) (*linkcard.Card, error)) {
	t.Helper()
	was, wait := fetchCard, cardWait
	fetchCard = fetch
	t.Cleanup(func() { fetchCard, cardWait = was, wait })
}

func TestALinkYouSendGetsACard(t *testing.T) {
	var pic bytes.Buffer
	_ = jpeg.Encode(&pic, image.NewRGBA(image.Rect(0, 0, 40, 20)), nil)
	stubCard(t, func(_ context.Context, link string) (*linkcard.Card, error) {
		if link != "https://example.com/a" {
			return nil, errors.New("another link")
		}
		return &linkcard.Card{Title: "A page", Picture: pic.Bytes()}, nil
	})
	m, st, c, chat := startLine(t)
	msg, err := m.SendText(t.Context(), chat, model.Outgoing{Text: "Look: https://example.com/a.", LinkCard: true})
	if err != nil {
		t.Fatal(err)
	}
	got := waitStatus(t, st, msg.ID, model.StatusSent)
	if len(got.Previews) != 1 || got.Previews[0].Title != "A page" || got.Previews[0].Width != 40 || got.Previews[0].ImageURL == "" {
		t.Fatalf("previews: %+v", got.Previews)
	}
	// Sending it again after a restart takes the card along.
	if wire := wireCard(got.Previews[0]); wire.MatchedURL != "https://example.com/a" || mediaIDFromURI(wire.ImageURL) == "" {
		t.Errorf("wire: %+v", wire)
	}
	if !slices.Equal(c.texts(), []string{"Look: https://example.com/a."}) {
		t.Errorf("sent %q", c.texts())
	}
}

func TestASlowPageDoesNotHoldAMessage(t *testing.T) {
	answer := make(chan struct{})
	stubCard(t, func(context.Context, string) (*linkcard.Card, error) {
		<-answer
		return &linkcard.Card{Title: "Late"}, nil
	})
	cardWait = 20 * time.Millisecond
	m, st, c, chat := startLine(t)
	msg, err := m.SendText(t.Context(), chat, model.Outgoing{Text: "https://example.com", LinkCard: true})
	if err != nil {
		t.Fatal(err)
	}
	next := sendText(t, m, chat, "after it")
	waitStatus(t, st, next.ID, model.StatusSent)
	if !slices.Equal(c.texts(), []string{"https://example.com", "after it"}) {
		t.Errorf("sent %q", c.texts())
	}
	close(answer)
	eventually(t, "the card", func() (bool, bool) {
		got, err := st.GetMessage(t.Context(), msg.ID)
		return true, err == nil && len(got.Previews) == 1
	})
}

func TestNoPageIsFetchedWithoutAsking(t *testing.T) {
	stubCard(t, func(context.Context, string) (*linkcard.Card, error) {
		t.Error("fetched")
		return nil, errors.New("no")
	})
	m, st, _, chat := startLine(t)
	waitStatus(t, st, sendText(t, m, chat, "https://example.com").ID, model.StatusSent)
}

func TestTheCardGoesAlong(t *testing.T) {
	card := make(chan *event.BeeperLinkPreview, 1)
	card <- wireCard(model.LinkPreview{URL: "https://example.com", Title: "A page"})
	content := &event.MessageEventContent{MsgType: event.MsgText, Body: "https://example.com"}
	o := &outItem{evt: &event.Event{Content: event.Content{Parsed: content}}, card: card}
	addCard(t.Context(), o)
	if len(content.BeeperLinkPreviews) != 1 || content.BeeperLinkPreviews[0].Title != "A page" || o.card != nil {
		t.Errorf("%+v", content.BeeperLinkPreviews)
	}
}
