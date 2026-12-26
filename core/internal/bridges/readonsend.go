package bridges

import (
	"context"
	"time"

	messenger "go.mau.fi/mautrix-meta/pkg/connector"
	instagram "go.mau.fi/mautrix-meta/pkg/igconnector"
	whatsapp "go.mau.fi/mautrix-whatsapp/pkg/connector"
	"maunium.net/go/mautrix/bridgev2"
	"maunium.net/go/mautrix/event"
	"maunium.net/go/mautrix/id"

	"github.com/IAMichan/atrium/core/internal/model"
)

// Some connectors ask the bridge to say that everything was read before each message, reaction or
// other change that the user sends (ImplicitReadReceipts). It does not ask whether the user reads the
// chat privately, so an answer told it after all. That is off here, and Atrium says it itself in the
// chats where it may (Connector.ReadsOnSend).

func init() {
	noImplicitReads(&whatsapp.WhatsAppConnector{}, &instagram.IGConnector{}, &messenger.MetaConnector{})
}

// noImplicitReads is for an init: a connector shares one value among all its clients, so it can only
// change before any of them runs.
func noImplicitReads(connectors ...bridgev2.NetworkConnector) {
	for _, nc := range connectors {
		nc.GetCapabilities().ImplicitReadReceipts = false
	}
}

// saysRead tells which events used to come with a read receipt.
func saysRead(t event.Type) bool {
	return t.Class != event.EphemeralEventType && !t.IsAccountData() && t != event.StateMember
}

// readOnSend tells the network that the chat was read up to what the user sends now, next to the
// queue. In a chat that is read privately only the time of disappearing messages starts.
func (m *Manager) readOnSend(nb *netBridge, chat *model.Chat, roomID id.RoomID, evtID id.EventID, at time.Time) {
	log := nb.br.Log.With().Str("action", "read on send").Stringer("room_id", roomID).Logger()
	defer func() {
		if v := recover(); v != nil {
			log.Error().Any("panic", v).Msg("Saying that a chat was read panicked")
		}
	}()
	ctx, cancel := context.WithTimeout(log.WithContext(m.ctx), asideTimeout)
	defer cancel()
	portal, err := nb.br.GetPortalByMXID(ctx, roomID)
	if err != nil || portal == nil {
		return
	}
	user, err := nb.br.GetUserByMXID(ctx, userMXID)
	if err != nil {
		return
	}
	login, userPortal, err := portal.FindPreferredLogin(ctx, user, false)
	if err != nil || login == nil {
		return
	}
	if m.Private != nil && m.Private(ctx, chat) {
		portal.Internal().StartDisappearingAfterRead(ctx, login, at, at, true)
		return
	}
	portal.Internal().CallReadReceiptHandler(ctx, login, nil, &bridgev2.MatrixReadReceipt{
		Portal: portal, EventID: evtID, Implicit: true, ReadUpTo: at, Receipt: event.ReadReceipt{Timestamp: at},
	}, userPortal)
}
