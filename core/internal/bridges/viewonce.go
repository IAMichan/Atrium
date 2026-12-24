package bridges

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"

	whatsapp "go.mau.fi/mautrix-whatsapp/pkg/connector"
	"go.mau.fi/mautrix-whatsapp/pkg/waid"
	"go.mau.fi/whatsmeow"
	"go.mau.fi/whatsmeow/proto/waE2E"
	"go.mau.fi/whatsmeow/types"
	"google.golang.org/protobuf/proto"
	"maunium.net/go/mautrix/bridgev2"
	"maunium.net/go/mautrix/bridgev2/database"
	"maunium.net/go/mautrix/bridgev2/networkid"
	"maunium.net/go/mautrix/event"
)

// Photos and videos that the other side can open once. In the chat they are a card, as on the
// phone: the file only stays until the network has it. The Signal and Telegram connectors can send
// them. The one of WhatsApp cannot, so Atrium wraps the message itself (waOnce).

// openOnce is how the bridge library says that something opens once.
var openOnce = event.BeeperViewLimitedMedia{Type: "count", Count: 1}

// viewOnceKinds lists the kinds of files that can go as view once.
func viewOnceKinds(f *event.RoomFeatures) (kinds []string) {
	can := func(t event.CapabilityMsgType) bool {
		return f.File[t] != nil && f.File[t].SupportsViewLimitedType(&openOnce)
	}
	if can(event.MsgImage) {
		kinds = append(kinds, "image")
	}
	if can(event.MsgVideo) {
		kinds = append(kinds, "video")
	}
	return kinds
}

// onceContent is the file in an event that opens once, nil for everything else.
func onceContent(evt *event.Event) *event.MessageEventContent {
	if mc, ok := evt.Content.Parsed.(*event.MessageEventContent); ok && mc.BeeperViewLimited != nil {
		return mc
	}
	return nil
}

// --- the file -------------------------------------------------------------------

// holdOnce notes that a view-once message needs a file. The same photo can be on its way to more chats.
func (m *Manager) holdOnce(mediaID string) {
	m.out.mu.Lock()
	defer m.out.mu.Unlock()
	if m.out.once == nil {
		m.out.once = make(map[string]int)
	}
	m.out.once[mediaID]++
}

// letGoOnce tells whether no view-once message needs the file any more.
func (m *Manager) letGoOnce(mediaID string) bool {
	m.out.mu.Lock()
	defer m.out.mu.Unlock()
	if m.out.once[mediaID]--; m.out.once[mediaID] > 0 {
		return false
	}
	delete(m.out.once, mediaID)
	return true
}

// doneWithOnce cleans up after a view-once message that was sent, or that never will be. Its file
// goes, unless the person chose to keep such messages.
func (m *Manager) doneWithOnce(o *outItem, sent bool) {
	mc := onceContent(o.evt)
	if mc == nil {
		return
	}
	nb, err := m.net(o.chat.Network)
	if err != nil {
		return
	}
	ctx := nb.br.Log.WithContext(m.ctx)
	last := m.letGoOnce(mediaIDFromURI(mc.URL))
	if keep, err := m.store.KeepsVanishing(ctx); sent && err == nil && keep {
		text, html := capText(mc.Body), safeHTML(mc)
		if mc.Body == mc.FileName {
			text, html = "", ""
		}
		err = m.store.KeepViewOnce(ctx, MessageIDFromEvent(o.evt.ID), text, html, nb.mx.attachments(ctx, mc, kindForMsgType(mc.MsgType)))
		if err == nil {
			return
		}
		m.log.Warn().Err(err).Msg("Could not keep a view-once message")
	}
	if last {
		nb.mx.dropMedia(ctx, mc)
	}
}

// forgetFailed lets go of a failed message that the user deleted: it cannot be sent again.
func (m *Manager) forgetFailed(msgID string) {
	evtID := EventIDFromMessage(msgID)
	m.out.mu.Lock()
	o := m.out.failed[evtID]
	delete(m.out.failed, evtID)
	m.out.mu.Unlock()
	if o != nil {
		m.doneWithOnce(o, false)
	}
}

// --- WhatsApp -------------------------------------------------------------------

// onceClient gives the client that sends view-once files for a connector that cannot do it itself,
// nil for the others. A variable for the tests.
var onceClient = func(client bridgev2.NetworkAPI) bridgev2.NetworkAPI {
	if wa, ok := client.(*whatsapp.WhatsAppClient); ok && wa.Client != nil {
		return waOnce{wa}
	}
	return nil
}

// sendOnce sends a view-once file with the client of onceClient, and tells whether it did. The
// connector only knows its own type of client, so this one cannot take its place: it gets the
// message next to the queue of the bridge.
func (m *Manager) sendOnce(ctx context.Context, nb *netBridge, o *outItem, evt *event.Event) bool {
	if onceContent(evt) == nil {
		return false
	}
	_, ul, err := m.findLogin(ctx, o.chat.AccountID)
	if err != nil || ul.Client == nil {
		return false // the bridge says what is wrong
	}
	client := onceClient(ul.Client)
	if client == nil {
		return false
	}
	portal, err := nb.br.GetPortalByMXID(ctx, evt.RoomID)
	if err != nil || portal == nil {
		return false
	}
	m.waitForEarlier(ctx, o)
	ctx = nb.br.Log.With().Stringer("event_id", evt.ID).Str("action", "send view once").Logger().WithContext(ctx)
	defer func() {
		if v := recover(); v != nil {
			nb.br.Log.Error().Any("panic", v).Msg("Sending a view-once file panicked")
			portal.Internal().SendErrorStatus(ctx, evt, bridgev2.ErrPanicInEventHandler)
		}
	}()
	if !ul.Client.IsLoggedIn() {
		portal.Internal().SendErrorStatus(ctx, evt, bridgev2.ErrNotLoggedIn)
		return true
	}
	as := &bridgev2.UserLogin{UserLogin: ul.UserLogin, Bridge: ul.Bridge, User: ul.User, Log: ul.Log, Client: client, BridgeState: ul.BridgeState}
	if res := portal.Internal().HandleMatrixMessage(ctx, as, nil, evt); res.SendMSS {
		if res.Error != nil {
			portal.Internal().SendErrorStatus(ctx, evt, res.Error)
		} else {
			portal.Internal().SendSuccessStatus(ctx, evt, 0, "", nil)
		}
	}
	return true
}

// waitForEarlier returns when the bridge has sent what it got before in this chat, so the order stays.
func (m *Manager) waitForEarlier(ctx context.Context, o *outItem) {
	busy := func() bool {
		b := &m.out
		b.mu.Lock()
		defer b.mu.Unlock()
		for _, f := range b.flying {
			// One that has to go again waits behind this one, so waiting for it would never end.
			if f != o && f.evt.RoomID == o.evt.RoomID && !slices.Contains(b.lanes[o.evt.RoomID], f) {
				return true
			}
		}
		return false
	}
	for start := time.Now(); busy() && time.Since(start) < lineWait; {
		if !pause(ctx, lineTick) {
			return
		}
	}
}

// waOnce is the WhatsApp client, but for files that open once.
type waOnce struct{ *whatsapp.WhatsAppClient }

func (c waOnce) GetCapabilities(ctx context.Context, portal *bridgev2.Portal) *event.RoomFeatures {
	f := c.WhatsAppClient.GetCapabilities(ctx, portal)
	jid, err := waid.ParsePortalID(portal.ID)
	if f == nil || err != nil {
		return f
	}
	// Not in channels, status updates and the announcements of a community.
	person := jid.Server == types.DefaultUserServer || jid.Server == types.HiddenUserServer
	if meta, ok := portal.Metadata.(*waid.PortalMetadata); !person && jid.Server != types.GroupServer || ok && meta.CommunityAnnouncementGroup {
		return f
	}
	return withOnce(f)
}

// withOnce is a copy of what a chat can do, with photos and videos that open once.
func withOnce(f *event.RoomFeatures) *event.RoomFeatures {
	more := *f
	more.File = f.File.Clone()
	for _, t := range []event.CapabilityMsgType{event.MsgImage, event.MsgVideo} {
		if file := more.File[t]; file != nil {
			file.ViewLimitedTypes = []*event.BeeperViewLimitedMedia{&openOnce}
		}
	}
	return &more
}

// HandleMatrixMessage does what the one of the connector does, with the message wrapped.
func (c waOnce) HandleMatrixMessage(ctx context.Context, msg *bridgev2.MatrixMessage) (*bridgev2.MatrixMessageResponse, error) {
	chat, err := waid.ParsePortalID(msg.Portal.ID)
	if err != nil {
		return nil, err
	}
	plain, req, err := c.Main.MsgConv.ToWhatsApp(ctx, c.Client, msg.Event, msg.Content, msg.ReplyTo, msg.ThreadRoot, msg.Portal, msg.OrigSender)
	if err != nil {
		return nil, fmt.Errorf("failed to convert message: %w", err)
	}
	wrapped, err := wrapOnce(plain)
	if err != nil {
		return nil, err
	}
	if req == nil {
		req = &whatsmeow.SendRequestExtra{}
	}
	if req.ID = types.MessageID(msg.InputTransactionID); !strings.HasPrefix(req.ID, whatsmeow.WebMessageIDPrefix) {
		req.ID = c.Client.GenerateMessageID()
	}
	req.CheckPermissions = true
	byNumber, byLID := waid.MakeMessageID(chat, c.JID, req.ID), waid.MakeMessageID(chat, c.GetLID(), req.ID)
	msg.AddPendingToIgnore(networkid.TransactionID(byNumber))
	msg.AddPendingToIgnore(networkid.TransactionID(byLID))
	resp, err := c.Client.SendMessage(ctx, chat, wrapped, *req)
	if err != nil {
		return nil, err
	}
	sent, other := byNumber, byLID
	if resp.Sender == c.GetLID() {
		sent, other = byLID, byNumber
	}
	msg.RemovePending(networkid.TransactionID(other))
	return &bridgev2.MatrixMessageResponse{
		DB: &database.Message{
			ID: sent, SenderID: waid.MakeUserID(resp.Sender), Timestamp: resp.Timestamp,
			Metadata: &waid.MessageMetadata{SenderDeviceID: c.JID.Device},
		},
		StreamOrder:   resp.Timestamp.Unix(),
		RemovePending: networkid.TransactionID(sent),
	}, nil
}

// wrapOnce makes a photo or video open once. The small picture that WhatsApp shows before a file is
// there goes: it would stay visible.
func wrapOnce(msg *waE2E.Message) (*waE2E.Message, error) {
	switch {
	case msg.GetImageMessage() != nil:
		msg.ImageMessage.ViewOnce, msg.ImageMessage.JPEGThumbnail = proto.Bool(true), nil
	case msg.GetVideoMessage() != nil:
		msg.VideoMessage.ViewOnce, msg.VideoMessage.JPEGThumbnail = proto.Bool(true), nil
	default:
		// Never send it as an ordinary message instead.
		return nil, errors.New("only photos and videos can be sent as view once")
	}
	return &waE2E.Message{ViewOnceMessage: &waE2E.FutureProofMessage{Message: msg}}, nil
}
