package bridges

import (
	"context"
	"errors"
	"slices"
	"sync"
	"time"

	"go.mau.fi/mautrix-whatsapp/pkg/msgconv"
	"go.mau.fi/mautrix-whatsapp/pkg/waid"
	"go.mau.fi/whatsmeow"
	"go.mau.fi/whatsmeow/proto/waE2E"
	"go.mau.fi/whatsmeow/types"
	"go.mau.fi/whatsmeow/types/events"
	"maunium.net/go/mautrix/bridgev2/networkid"
	"maunium.net/go/mautrix/event"
	"maunium.net/go/mautrix/id"

	"github.com/IAMichan/atrium/core/internal/model"
)

// The phone answers only a few questions about single messages and then stays silent for a long
// time. A question for a piece of history it answers within seconds, with the keys of all files in
// it. So that is what Atrium asks first, and every file it finds on the way is helped at once.

const (
	askPiece = 50 // messages in one answer, as WhatsApp itself asks
	askAhead = 10 // of which this many are newer than the file somebody looks at
)

var errNotInHistory = errors.New("the history of the phone does not have this file")

// historyPhone is a phone that can be asked for a piece of history.
type historyPhone interface {
	phone
	BuildHistorySyncRequest(before *types.MessageInfo, count int) *waE2E.Message
	history(ctx context.Context, n *waE2E.HistorySyncNotification) ([]*events.Message, error)
	number(ctx context.Context, lid types.JID) types.JID
}

type realPhone struct{ *whatsmeow.Client }

func (p realPhone) history(ctx context.Context, n *waE2E.HistorySyncNotification) (out []*events.Message, err error) {
	blob, err := p.DownloadHistorySync(ctx, n, true)
	if err != nil {
		return nil, err
	}
	for _, c := range blob.GetConversations() {
		for _, m := range c.GetMessages() {
			if e, err := p.ParseWebMessage(types.EmptyJID, m.GetMessage()); err == nil {
				out = append(out, e)
			}
		}
	}
	return out, nil
}

func (p realPhone) number(ctx context.Context, lid types.JID) types.JID {
	pn, _ := p.Store.LIDs.GetPNForLID(ctx, lid)
	return pn
}

// askedChat makes the files of one chat wait for one question instead of each asking their own.
type askedChat struct {
	sync.Mutex
	silent time.Time // when the phone last did not answer
}

// findKey gets the key of a file whose message has none. Nil without an error means that the file
// was already helped by the answer to another one.
func (m *Manager) findKey(ctx context.Context, nb *netBridge, msgID, ref string) (*model.Attachment, error) {
	r, err := nb.waRow(ctx, msgID)
	if err != nil {
		return nil, err
	}
	// The connector may have kept it all along.
	if a, _, _ := m.keptMedia(ctx, nb, r); a != nil {
		return a, nil
	}
	began := time.Now()
	v, _ := nb.asked.LoadOrStore(r.id.Chat.String(), &askedChat{})
	chat := v.(*askedChat)
	chat.Lock()
	defer chat.Unlock()
	msg, err := m.store.GetMessage(ctx, msgID)
	if err != nil {
		return nil, err
	}
	if !slices.ContainsFunc(msg.Attachments, func(a model.Attachment) bool { return a.RetryRef == ref }) {
		return nil, nil
	}
	if chat.silent.After(began) {
		return nil, errPhoneSilent
	}
	a, err := m.askHistory(ctx, nb, r, msgID)
	if err == nil || ctx.Err() != nil {
		return a, err
	}
	m.log.Debug().Err(err).Msg("No key in the history, asking for the message itself")
	a, err = m.askMessage(ctx, nb, msgID)
	if errors.Is(err, errPhoneSilent) {
		chat.silent = time.Now()
	}
	return a, err
}

// askHistory asks the phone for the messages around a file, and answers that file. Others in the
// same piece that miss their key get it too, and come in: they are next to what is looked at.
func (m *Manager) askHistory(ctx context.Context, nb *netBridge, r *waRow, msgID string) (*model.Attachment, error) {
	if s := r.id.Chat.Server; s != types.DefaultUserServer && s != types.HiddenUserServer && s != types.GroupServer {
		return nil, errNotInHistory
	}
	plain, err := nb.phoneOf(r.receiver)
	if err != nil {
		return nil, err
	}
	p, ok := plain.(historyPhone)
	if c, real := plain.(*whatsmeow.Client); real {
		p, ok = realPhone{c}, true
	}
	if !ok {
		return nil, errNotInHistory
	}
	before, err := nb.anchorAfter(ctx, r)
	if err != nil {
		return nil, err
	}
	before.Chat = nb.phoneChat(ctx, p, r.id.Chat)
	before.IsFromMe = p.BuildMessageKey(r.id.Chat, before.Sender, before.ID).GetFromMe()
	found, err := askPieceOf(ctx, p, before)
	if err != nil {
		return nil, err
	}
	ids, err := nb.messagesOf(ctx, r, found)
	if err != nil {
		return nil, err
	}
	var wanted *model.Attachment
	for _, e := range found {
		file, mc, kind := fileIn(e)
		other, here := ids[e.Info.ID]
		if !here || file == nil || len(file.GetMediaKey()) == 0 {
			continue
		}
		if other == msgID {
			if wanted, err = nb.keepKey(ctx, r, file, mc, kind); err != nil {
				return nil, err
			}
			continue
		}
		m.helpOther(ctx, nb, other, file, mc, kind)
	}
	if wanted == nil {
		return nil, errNotInHistory
	}
	return wanted, nil
}

// helpOther gives a file its key when it waits for one.
func (m *Manager) helpOther(ctx context.Context, nb *netBridge, msgID string, file msgconv.MediaMessage, mc *event.MessageEventContent, kind string) {
	msg, err := m.store.GetMessage(ctx, msgID)
	if err != nil || len(msg.Attachments) != 1 || !isAsk(msg.Attachments[0].RetryRef) {
		return
	}
	r, err := nb.waRow(ctx, msgID)
	if err != nil {
		return
	}
	a, err := nb.keepKey(ctx, r, file, mc, kind)
	if err != nil {
		return
	}
	if kind == "file" || kind == "video" {
		// Only what shows in the chat itself comes by itself, unless somebody asked for it.
		if msg.Attachments[0].State != model.MediaQueued {
			a.State = model.MediaOnDemand
		}
	}
	if _, err = m.store.ReplaceAttachment(ctx, msgID, msg.Attachments[0].RetryRef, *a); err != nil {
		m.log.Debug().Err(err).Msg("Could not save the key of a file")
	}
}

// askPieceOf asks for the messages before one, and waits for them.
func askPieceOf(ctx context.Context, p historyPhone, before *types.MessageInfo) ([]*events.Message, error) {
	ctx, stop := context.WithTimeoutCause(ctx, askWait, errPhoneSilent)
	defer stop()
	answers := make(chan *waE2E.HistorySyncNotification, 16)
	id := p.AddEventHandler(func(evt any) {
		e, ok := evt.(*events.Message)
		if !ok {
			return
		}
		n := e.Message.GetProtocolMessage().GetHistorySyncNotification()
		if !e.Info.IsFromMe || n.GetSyncType() != waE2E.HistorySyncType_ON_DEMAND {
			return
		}
		select {
		case answers <- n:
		default:
		}
	})
	defer p.RemoveEventHandler(id)
	sent, err := p.SendPeerMessage(ctx, p.BuildHistorySyncRequest(before, askPiece))
	if err != nil {
		return nil, err
	}
	for {
		select {
		case n := <-answers:
			if n.GetPeerDataRequestSessionID() == sent.ID {
				return p.history(ctx, n)
			}
		case <-ctx.Done():
			return nil, context.Cause(ctx)
		}
	}
}

// anchorAfter picks a message a little newer than the file: the phone sends what came before it.
func (nb *netBridge) anchorAfter(ctx context.Context, r *waRow) (*types.MessageInfo, error) {
	rows, err := nb.db.Query(ctx, `
		SELECT o.id, o.timestamp FROM message w JOIN message o
			ON o.bridge_id = w.bridge_id AND o.room_id = w.room_id AND o.room_receiver = w.room_receiver AND o.timestamp > w.timestamp
		WHERE w.mxid = $1 ORDER BY o.timestamp LIMIT $2`, r.mxid, askAhead)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out *types.MessageInfo
	for rows.Next() {
		var raw string
		var ts int64
		if err = rows.Scan(&raw, &ts); err != nil {
			return nil, err
		}
		if at, err := waid.ParseMessageID(networkid.MessageID(raw)); err == nil {
			out = &types.MessageInfo{MessageSource: types.MessageSource{Sender: at.Sender}, ID: at.ID, Timestamp: time.Unix(0, ts)}
		}
	}
	if err = rows.Err(); err == nil && out == nil {
		err = errNotInHistory // it is the newest message of the chat
	}
	return out, err
}

// phoneChat is what the phone calls a chat. A private one is still under its number there, and a
// question under the newer address gets no answer.
func (nb *netBridge) phoneChat(ctx context.Context, p historyPhone, chat types.JID) types.JID {
	if chat.Server != types.HiddenUserServer {
		return chat
	}
	var known *string
	err := nb.db.QueryRow(ctx, `SELECT history_chat_jid FROM whatsapp_history_sync_conversation WHERE chat_jid = $1`, chat.String()).Scan(&known)
	if err == nil && known != nil && *known != "" {
		if jid, err := types.ParseJID(*known); err == nil {
			return jid
		}
	}
	if pn := p.number(ctx, chat); !pn.IsEmpty() {
		return pn
	}
	return chat
}

// messagesOf finds the messages of a piece of history here, by their WhatsApp ID.
func (nb *netBridge) messagesOf(ctx context.Context, r *waRow, found []*events.Message) (map[string]string, error) {
	if len(found) == 0 {
		return nil, nil
	}
	first, last := found[0].Info.Timestamp, found[0].Info.Timestamp
	for _, e := range found {
		if e.Info.Timestamp.Before(first) {
			first = e.Info.Timestamp
		}
		if e.Info.Timestamp.After(last) {
			last = e.Info.Timestamp
		}
	}
	rows, err := nb.db.Query(ctx, `
		SELECT o.id, o.mxid FROM message w JOIN message o
			ON o.bridge_id = w.bridge_id AND o.room_id = w.room_id AND o.room_receiver = w.room_receiver
		WHERE w.mxid = $1 AND o.timestamp BETWEEN $2 AND $3`,
		r.mxid, first.Add(-time.Second).UnixNano(), last.Add(time.Second).UnixNano())
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[string]string{}
	for rows.Next() {
		var raw, mxid string
		if err = rows.Scan(&raw, &mxid); err != nil {
			return nil, err
		}
		if at, err := waid.ParseMessageID(networkid.MessageID(raw)); err == nil {
			out[at.ID] = MessageIDFromEvent(id.EventID(mxid))
		}
	}
	return out, rows.Err()
}
