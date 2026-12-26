package bridges

import (
	"bytes"
	"context"
	"image/jpeg"
	"strings"
	"time"

	"maunium.net/go/mautrix/event"

	"github.com/IAMichan/atrium/core/internal/linkcard"
	"github.com/IAMichan/atrium/core/internal/model"
	"github.com/IAMichan/atrium/core/internal/store"
)

// cardLimit is how long a page may take. A message only waits for cardWait: after that it goes without
// its card, which then still shows here. Variables for the tests.
var (
	cardLimit = 15 * time.Second
	cardWait  = 4 * time.Second
	fetchCard = linkcard.Fetcher{}.Fetch
)

// makeCard fetches the page of a link the user sends, and puts the card under the message.
func (m *Manager) makeCard(messageID, link string) <-chan *event.BeeperLinkPreview {
	ready := make(chan *event.BeeperLinkPreview, 1)
	go func() {
		defer close(ready)
		ctx, cancel := context.WithTimeout(m.ctx, cardLimit)
		defer cancel()
		card, err := fetchCard(ctx, link)
		if err != nil {
			return // most often a page without a title; the error can name the address
		}
		p := model.LinkPreview{URL: link, Title: card.Title, Description: card.Description, SiteName: card.SiteName}
		if card.Picture != nil {
			if err = m.keepCardPicture(ctx, &p, card.Picture); err != nil {
				m.log.Warn().Err(err).Msg("Could not keep the picture of a link")
			}
		}
		if p.Title == "" && p.ImageURL == "" {
			return
		}
		if err = m.store.SetPreviews(ctx, messageID, []model.LinkPreview{p}); err != nil {
			return // deleted in the meantime
		}
		ready <- wireCard(p)
	}()
	return ready
}

func (m *Manager) keepCardPicture(ctx context.Context, p *model.LinkPreview, picture []byte) error {
	size, err := jpeg.DecodeConfig(bytes.NewReader(picture))
	if err != nil {
		return err
	}
	id, n, err := m.media.Put(bytes.NewReader(picture))
	if err != nil {
		return err
	}
	if err = m.store.PutMediaMeta(ctx, store.MediaMeta{ID: id, Mime: "image/jpeg", Name: "link.jpg", Size: n}); err != nil {
		return err
	}
	p.ImageURL, p.Width, p.Height = model.MediaURL(id), size.Width, size.Height
	return nil
}

// wireCard is a card as the connectors read it.
func wireCard(p model.LinkPreview) *event.BeeperLinkPreview {
	out := &event.BeeperLinkPreview{MatchedURL: p.URL, LinkPreview: event.LinkPreview{
		CanonicalURL: p.URL, Title: p.Title, Description: p.Description, SiteName: p.SiteName,
	}}
	if id, ok := strings.CutPrefix(p.ImageURL, "/v1/media/"); ok {
		out.ImageURL, out.ImageType = contentURI(id), "image/jpeg"
		out.ImageWidth, out.ImageHeight = event.IntOrString(p.Width), event.IntOrString(p.Height)
	}
	return out
}

// addCard gives a message its card, when that is there in time.
func addCard(ctx context.Context, o *outItem) {
	card := o.card
	if o.card = nil; card == nil {
		return
	}
	late := time.NewTimer(cardWait)
	defer late.Stop()
	select {
	case p := <-card:
		if c, ok := o.evt.Content.Parsed.(*event.MessageEventContent); ok && p != nil {
			c.BeeperLinkPreviews = []*event.BeeperLinkPreview{p}
		}
	case <-late.C:
	case <-ctx.Done():
	}
}
