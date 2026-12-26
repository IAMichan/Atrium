package bridges

import (
	"context"

	"maunium.net/go/mautrix/bridgev2"
	"maunium.net/go/mautrix/event"

	"github.com/IAMichan/atrium/core/internal/model"
	"github.com/IAMichan/atrium/core/internal/store"
	"github.com/IAMichan/atrium/core/internal/t3code"
)

// Mirror repeats what the user did to a chat here on the network itself, so the phone shows the
// same: pinned, muted and marked as unread. It only sends what the network can store and returns
// at once; a network that refuses changes nothing here.
//
// Archiving is only repeated for T3 Code, where it settles a thread: no other connector can send it.
func (m *Manager) Mirror(ctx context.Context, chat *model.Chat, p store.ChatPatch, unread *bool) {
	_, ul, err := m.connectedLogin(ctx, chat.AccountID)
	if err != nil {
		return
	}
	if p.Archived != nil && chat.Network == t3code.NetworkID {
		m.putAway(ctx, chat, *p.Archived)
	}
	send := func(typ event.Type, content any) {
		if err := m.queue(chat, &event.Event{Type: typ, Content: event.Content{Parsed: content}}); err != nil {
			m.log.Warn().Err(err).Str("type", typ.Type).Msg("Could not repeat a change on the network")
		}
	}
	if _, ok := ul.Client.(bridgev2.TagHandlingNetworkAPI); ok && p.Pinned != nil {
		tags := event.Tags{}
		if *p.Pinned {
			tags[event.RoomTagFavourite] = event.TagMetadata{}
		}
		send(event.AccountDataRoomTags, &event.TagEventContent{Tags: tags})
	}
	if _, ok := ul.Client.(bridgev2.MuteHandlingNetworkAPI); ok && p.MutedUntil != nil {
		send(event.AccountDataBeeperMute, &event.BeeperMuteEventContent{MutedUntil: *p.MutedUntil})
	}
	if _, ok := ul.Client.(bridgev2.MarkedUnreadHandlingNetworkAPI); ok && unread != nil {
		send(event.AccountDataMarkedUnread, &event.MarkedUnreadEventContent{Unread: *unread})
	}
}
