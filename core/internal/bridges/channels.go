package bridges

import (
	"context"
	"errors"
	"slices"
	"strings"
	"time"

	"go.mau.fi/mautrix-telegram/pkg/connector"
	whatsapp "go.mau.fi/mautrix-whatsapp/pkg/connector"
	"go.mau.fi/whatsmeow"
	"go.mau.fi/whatsmeow/types"
	"go.mau.fi/whatsmeow/types/events"
	"maunium.net/go/mautrix/bridgev2"
	"maunium.net/go/mautrix/bridgev2/networkid"
	"maunium.net/go/mautrix/id"
)

// Channels: one writes, many follow. To the connectors they are groups in which nobody may write,
// but a person does not read them as a conversation, so they get a kind of their own and the app
// keeps them out of the inbox.
//
// WhatsApp only tells about a channel once something is posted in it. So after connecting Atrium asks
// which channels the account follows, and for the last posts of each.

const (
	channelFirst = 20 * time.Second // after connecting: chats go first
	channelEvery = 6 * time.Hour
	channelPosts = 20
	channelMax   = 200
	channelPause = 400 * time.Millisecond
	// channelOld is the age from which a post does not count as unread. The first time all of them
	// come in at once, and nobody wants to clear a hundred channels.
	channelOld = 24 * time.Hour
)

// isChannel says whether a chat is a channel.
func isChannel(network string, portal *bridgev2.Portal) bool {
	switch network {
	case "whatsapp":
		return strings.HasSuffix(string(portal.ID), "@"+types.NewsletterServer)
	case "telegram":
		// The same prefix is used for large groups.
		meta, ok := portal.Metadata.(*connector.PortalMetadata)
		return ok && !meta.IsSuperGroup && !meta.IsCommunity && !meta.IsForumGeneral &&
			strings.HasPrefix(string(portal.ID), "channel:") && strings.Count(string(portal.ID), ":") == 1
	}
	return false
}

// oldPost says whether a message is a post in a channel that is too old to count as unread.
func (mx *localMX) oldPost(ctx context.Context, roomID id.RoomID, ts int64) bool {
	if mx.network != "whatsapp" && mx.network != "telegram" || time.Since(time.UnixMilli(ts)) < channelOld {
		return false
	}
	portal, err := mx.br.GetPortalByMXID(ctx, roomID)
	return err == nil && portal != nil && isChannel(mx.network, portal)
}

// channelSource is what WhatsApp is asked; tests have their own.
type channelSource interface {
	GetSubscribedNewsletters(ctx context.Context) ([]*types.NewsletterMetadata, error)
	GetNewsletterMessages(ctx context.Context, jid types.JID, params *whatsmeow.GetNewsletterMessagesParams) ([]*types.NewsletterMessage, error)
}

// resolveChannels brings the channels of an account up to date.
func (mx *localMX) resolveChannels(receiver networkid.UserLoginID) {
	if mx.network != "whatsapp" && mx.network != "telegram" {
		return
	}
	now := time.Now()
	mx.channelsMu.Lock()
	defer mx.channelsMu.Unlock()
	if last, ok := mx.channelsAt[receiver]; ok && now.Sub(last) < channelEvery {
		return
	}
	if mx.channelsAt == nil {
		mx.channelsAt = map[networkid.UserLoginID]time.Time{}
	}
	mx.channelsAt[receiver] = now
	go func() {
		ctx := mx.log.WithContext(mx.m.ctx)
		mx.renameChannels(ctx, receiver)
		if mx.network != "whatsapp" || !sleep(ctx, channelFirst) {
			return
		}
		if err := mx.followedChannels(ctx, receiver); err != nil && ctx.Err() == nil {
			mx.log.Warn().Err(err).Msg("Could not get the channels")
			mx.channelsMu.Lock()
			delete(mx.channelsAt, receiver) // again at the next connection
			mx.channelsMu.Unlock()
		}
	}()
}

// renameChannels corrects chats that an older version stored as groups.
func (mx *localMX) renameChannels(ctx context.Context, receiver networkid.UserLoginID) {
	portals, err := mx.br.GetAllPortalsWithMXID(ctx)
	if err != nil {
		mx.log.Warn().Err(err).Msg("Could not look for channels")
		return
	}
	for _, p := range portals {
		if p.Receiver == receiver && isChannel(mx.network, p) {
			mx.queueResolve(p.MXID)
		}
	}
}

func (mx *localMX) followedChannels(ctx context.Context, receiver networkid.UserLoginID) error {
	ul := mx.br.GetCachedUserLoginByID(receiver)
	if ul == nil {
		return nil
	}
	wa, ok := ul.Client.(*whatsapp.WhatsAppClient)
	if !ok || wa.Client == nil || !wa.IsLoggedIn() {
		return errors.New("the account is not connected")
	}
	return importChannels(ctx, wa.Client, func(evt any) { wa.Client.DangerousInternals().DispatchEvent(evt) }, channelPause)
}

// importChannels hands every followed channel and its last posts to the connector, as if they came
// in now. The connector knows the posts it already has.
func importChannels(ctx context.Context, src channelSource, dispatch func(evt any), pause time.Duration) error {
	list, err := src.GetSubscribedNewsletters(ctx)
	if err != nil {
		return err
	}
	var problems []error
	for _, c := range list[:min(len(list), channelMax)] {
		if c == nil || c.ID.Server != types.NewsletterServer {
			continue
		}
		dispatch(&events.NewsletterJoin{NewsletterMetadata: *c})
		posts, err := src.GetNewsletterMessages(ctx, c.ID, &whatsmeow.GetNewsletterMessagesParams{Count: channelPosts})
		if err != nil {
			problems = append(problems, err)
		}
		slices.SortStableFunc(posts, func(a, b *types.NewsletterMessage) int { return a.Timestamp.Compare(b.Timestamp) })
		for _, p := range posts {
			if p.Message == nil || p.MessageID == "" {
				continue // removed, or something this version does not know
			}
			evt := &events.Message{
				Info: types.MessageInfo{
					MessageSource: types.MessageSource{Chat: c.ID, Sender: c.ID},
					ID:            p.MessageID, ServerID: p.MessageServerID, Type: p.Type, Timestamp: p.Timestamp,
				},
				RawMessage: p.Message,
			}
			dispatch(evt.UnwrapRaw())
		}
		if !sleep(ctx, pause) {
			return ctx.Err()
		}
	}
	return errors.Join(problems...)
}

// sleep waits, and says whether it was not cut short.
func sleep(ctx context.Context, d time.Duration) bool {
	select {
	case <-ctx.Done():
		return false
	case <-time.After(d):
		return true
	}
}
