package bridges

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"time"

	"maunium.net/go/mautrix/bridgev2"
	"maunium.net/go/mautrix/bridgev2/networkid"
	"maunium.net/go/mautrix/bridgev2/provisionutil"
	"maunium.net/go/mautrix/event"
	"maunium.net/go/mautrix/id"

	"github.com/IAMichan/atrium/core/internal/model"
	"github.com/IAMichan/atrium/core/internal/richtext"
	"github.com/IAMichan/atrium/core/internal/store"
	"github.com/IAMichan/atrium/core/internal/upload"
)

// queue hands a synthetic Matrix event from the local user to the bridge.
// It runs asynchronously: the result comes back through SendMessageStatus.
func (m *Manager) queue(chat *model.Chat, evt *event.Event) error {
	nb, err := m.net(chat.Network)
	if err != nil {
		return err
	}
	evt.Sender = userMXID
	evt.RoomID = id.RoomID(chat.RoomID)
	if evt.Type.Class == event.EphemeralEventType {
		// The bridge code only looks at read receipts and typing that carry this mark.
		evt.Mautrix.EventSource |= event.SourceEphemeral
	}
	if evt.ID == "" {
		evt.ID = newEventID()
	}
	if evt.Timestamp == 0 {
		evt.Timestamp = time.Now().UnixMilli()
	}
	go func() {
		ctx := nb.br.Log.WithContext(m.ctx)
		res := nb.br.QueueMatrixEvent(ctx, evt)
		if res.Queued {
			return
		}
		m.finish(evt.ID, res.Error)
		if !res.Success && res.Error != nil {
			_ = m.refused(ctx, evt.ID, evt.Type, res.Error.Error())
		}
	}()
	return nil
}

// refused shows that the network did not take something. A reaction has no state, so it goes away.
func (m *Manager) refused(ctx context.Context, evtID id.EventID, typ event.Type, reason string) (err error) {
	switch {
	case isMessage(typ):
		_, err = m.store.SetMessageStatus(ctx, MessageIDFromEvent(evtID), model.StatusFailed, reason)
	case typ == event.EventReaction:
		_, err = m.store.RemoveReaction(ctx, string(evtID))
	}
	return err
}

// isMessage tells which events show up as a message with a delivery state.
func isMessage(t event.Type) bool {
	return t == event.EventMessage || t == event.EventSticker || t == event.EventUnstablePollStart
}

func relation(out model.Outgoing) *event.RelatesTo {
	if out.ReplyTo == "" && out.ThreadRoot == "" {
		return nil
	}
	rel := &event.RelatesTo{}
	switch {
	case out.ThreadRoot == "":
		rel.SetReplyTo(EventIDFromMessage(out.ReplyTo))
	case out.ReplyTo == "":
		rel.SetThread(EventIDFromMessage(out.ThreadRoot), EventIDFromMessage(out.ThreadRoot))
	default:
		rel.SetThread(EventIDFromMessage(out.ThreadRoot), EventIDFromMessage(out.ReplyTo))
		rel.IsFallingBack = false
	}
	return rel
}

// formatText applies formatting and mentions to an outgoing text.
func (m *Manager) formatText(chat *model.Chat, text string, mentions []model.Mention, content *event.MessageEventContent) (plain, html string) {
	content.Mentions = &event.Mentions{}
	var links []richtext.Mention
	if nb, err := m.net(chat.Network); err == nil {
		for _, p := range richtext.Mentions(text, mentions) {
			mxid := nb.mx.FormatGhostMXID(networkid.UserID(p.PersonID))
			links = append(links, richtext.Mention{Name: p.Name, Link: mxid.URI().MatrixToURL()})
			content.Mentions.Add(mxid)
		}
	}
	plain, html = richtext.Format(text, links)
	content.Body = plain
	if html != "" {
		content.Format, content.FormattedBody = event.FormatHTML, html
	}
	return plain, html
}

// insert stores an outgoing message in pending state. When the same
// transaction was sent before, it returns that message and true.
func (m *Manager) insert(ctx context.Context, chat *model.Chat, out model.Outgoing, n store.NewMessage) (*model.Message, id.EventID, bool, error) {
	if out.TxnID != "" {
		if existing, err := m.store.FindByTxnID(ctx, chat.ID, out.TxnID); err == nil {
			return existing, "", true, nil
		}
	}
	evtID := newEventID()
	n.ID, n.ChatID, n.IsMe, n.SenderName = MessageIDFromEvent(evtID), chat.ID, true, "You"
	n.Status, n.ClientTxnID = model.StatusPending, out.TxnID
	n.ReplyToID, n.ThreadRoot = out.ReplyTo, out.ThreadRoot
	msg, err := m.store.InsertMessage(ctx, n)
	return msg, evtID, false, err
}

// SendText sends a text message and returns it in pending state.
func (m *Manager) SendText(ctx context.Context, chat *model.Chat, out model.Outgoing) (*model.Message, error) {
	content := &event.MessageEventContent{MsgType: event.MsgText, RelatesTo: relation(out)}
	plain, html := m.formatText(chat, out.Text, out.Mentions, content)
	msg, evtID, done, err := m.insert(ctx, chat, out, store.NewMessage{Text: plain, HTML: html})
	if done || err != nil {
		return msg, err
	}
	return msg, m.queue(chat, &event.Event{ID: evtID, Type: event.EventMessage, Content: event.Content{Parsed: content}})
}

// SendMedia sends a file; the text of out is the caption.
func (m *Manager) SendMedia(ctx context.Context, chat *model.Chat, up model.Upload, out model.Outgoing) (*model.Message, error) {
	att, err := upload.Save(ctx, m.store, m.media, up)
	if err != nil {
		return nil, err
	}
	msgType := event.MsgFile
	switch att.Kind {
	case "image":
		msgType = event.MsgImage
	case "video":
		msgType = event.MsgVideo
	case "audio":
		msgType = event.MsgAudio
	}
	content := &event.MessageEventContent{
		MsgType: msgType, FileName: att.Name, URL: contentURI(att.ID), RelatesTo: relation(out),
		Info: &event.FileInfo{MimeType: att.Mime, Size: int(att.Size), Width: att.Width, Height: att.Height, Duration: att.DurationMS},
	}
	plain, html := m.formatText(chat, out.Text, out.Mentions, content)
	if content.Body == "" {
		content.Body = att.Name
	}
	evtType := event.EventMessage
	if att.Kind == "sticker" {
		evtType, content.MsgType, content.FileName = event.EventSticker, "", ""
	}
	if att.Voice {
		content.MSC3245Voice = &event.MSC3245Voice{}
		content.MSC1767Audio = &event.MSC1767Audio{Duration: att.DurationMS, Waveform: att.Waveform}
	}
	msg, evtID, done, err := m.insert(ctx, chat, out, store.NewMessage{
		Kind: "media", Text: plain, HTML: html, Attachments: []model.Attachment{*att},
	})
	if done || err != nil {
		return msg, err
	}
	return msg, m.queue(chat, &event.Event{ID: evtID, Type: evtType, Content: event.Content{Parsed: content}})
}

// SendLocation shares a place.
func (m *Manager) SendLocation(ctx context.Context, chat *model.Chat, loc model.Location, out model.Outgoing) (*model.Message, error) {
	name := firstNonEmpty(loc.Name, "Location")
	msg, evtID, done, err := m.insert(ctx, chat, out, store.NewMessage{Kind: "location", Text: name, Location: &loc})
	if done || err != nil {
		return msg, err
	}
	content := &event.MessageEventContent{
		MsgType: event.MsgLocation, Body: name, GeoURI: fmt.Sprintf("geo:%f,%f", loc.Lat, loc.Lng), RelatesTo: relation(out),
	}
	return msg, m.queue(chat, &event.Event{ID: evtID, Type: event.EventMessage, Content: event.Content{Parsed: content}})
}

// PollOptionID names an option by its text, like WhatsApp does, so votes can
// be matched whichever side made the poll.
func PollOptionID(text string) string {
	h := sha256.Sum256([]byte(text))
	return hex.EncodeToString(h[:])
}

// SendPoll starts a poll.
func (m *Manager) SendPoll(ctx context.Context, chat *model.Chat, poll model.Poll, out model.Outgoing) (*model.Message, error) {
	content := &event.PollStartEventContent{RelatesTo: relation(out), Mentions: &event.Mentions{}}
	content.PollStart = event.PollStart{
		Kind: "org.matrix.msc3381.poll.disclosed", MaxSelections: poll.MaxChoices,
		Question: event.MSC1767Message{Text: poll.Question},
	}
	for i := range poll.Options {
		o := &poll.Options[i]
		o.ID = PollOptionID(o.Text)
		content.PollStart.Answers = append(content.PollStart.Answers, event.PollOption{ID: o.ID, MSC1767Message: event.MSC1767Message{Text: o.Text}})
	}
	msg, evtID, done, err := m.insert(ctx, chat, out, store.NewMessage{Kind: "poll", Text: poll.Question, Poll: &poll})
	if done || err != nil {
		return msg, err
	}
	return msg, m.queue(chat, &event.Event{ID: evtID, Type: event.EventUnstablePollStart, Content: event.Content{Parsed: content}})
}

// Vote answers a poll; no answers takes the vote back.
func (m *Manager) Vote(ctx context.Context, chat *model.Chat, msg *model.Message, answers []string) error {
	before := m.store.OwnVote(ctx, msg.ID)
	if _, err := m.store.SetPollVote(ctx, msg.ID, "", "You", true, answers, 0); err != nil {
		return err
	}
	content := &event.PollResponseEventContent{
		RelatesTo: event.RelatesTo{Type: event.RelReference, EventID: EventIDFromMessage(msg.ID)},
		Response:  event.PollResponse{Answers: answers},
	}
	if err := m.act(ctx, chat, &event.Event{Type: event.EventUnstablePollResponse, Content: event.Content{Parsed: content}}); err != nil {
		_, _ = m.store.SetPollVote(context.WithoutCancel(ctx), msg.ID, "", "You", true, before, 0)
		return err
	}
	return m.RefreshPoll(ctx, chat, msg)
}

// RefreshPoll asks for the result, on networks that count votes themselves.
func (m *Manager) RefreshPoll(ctx context.Context, chat *model.Chat, msg *model.Message) error {
	_, ul, err := m.connectedLogin(ctx, chat.AccountID)
	if err != nil {
		return err
	}
	if _, ok := ul.Client.(bridgev2.PollResultsFetchingNetworkAPI); !ok {
		return nil
	}
	res, err := provisionutil.FetchPollResults(ctx, ul, EventIDFromMessage(msg.ID))
	if err != nil {
		return err
	}
	var mine []string
	_, err = m.store.UpdatePoll(ctx, msg.ID, func(p *model.Poll) {
		p.Closed, p.TotalVoters = res.Closed, res.TotalVoters
		for _, a := range res.Answers {
			for i := range p.Options {
				if p.Options[i].ID == a.ID {
					p.Options[i].Votes = a.Voters
				}
			}
			if a.Chosen {
				mine = append(mine, a.ID)
			}
		}
	})
	if err != nil {
		return err
	}
	_, err = m.store.SetPollVote(ctx, msg.ID, "", "You", true, mine, 0)
	return err
}

// Edit changes the text of one of the user's messages.
func (m *Manager) Edit(ctx context.Context, chat *model.Chat, msg *model.Message, text string) error {
	if !msg.Sender.IsMe {
		return errors.New("only your own messages can be edited")
	}
	fresh := &event.MessageEventContent{MsgType: event.MsgText}
	plain, html := m.formatText(chat, text, nil, fresh)
	content := &event.MessageEventContent{
		MsgType: event.MsgText, Body: "* " + plain, NewContent: fresh,
		RelatesTo: (&event.RelatesTo{}).SetReplace(EventIDFromMessage(msg.ID)),
	}
	if _, err := m.store.EditMessage(ctx, msg.ID, plain, html, 0); err != nil {
		return err
	}
	return m.queue(chat, &event.Event{Type: event.EventMessage, Content: event.Content{Parsed: content}})
}

// Delete removes a message for everyone (when the network allows it).
func (m *Manager) Delete(ctx context.Context, chat *model.Chat, msg *model.Message) error {
	target := EventIDFromMessage(msg.ID)
	if _, err := m.store.MarkMessageDeleted(ctx, msg.ID); err != nil {
		return err
	}
	return m.queue(chat, &event.Event{
		Type: event.EventRedaction, Redacts: target,
		Content: event.Content{Parsed: &event.RedactionEventContent{Redacts: target}},
	})
}

// React adds the user's reaction to a message.
func (m *Manager) React(ctx context.Context, chat *model.Chat, msg *model.Message, key string) error {
	if _, err := m.store.FindOwnReaction(ctx, msg.ID, key); err == nil {
		return nil
	}
	evtID := newEventID()
	if _, err := m.store.AddReaction(ctx, string(evtID), msg.ID, "", "You", true, key, 0); err != nil {
		return err
	}
	content := &event.ReactionEventContent{RelatesTo: event.RelatesTo{Type: event.RelAnnotation, EventID: EventIDFromMessage(msg.ID), Key: key}}
	return m.queue(chat, &event.Event{ID: evtID, Type: event.EventReaction, Content: event.Content{Parsed: content}})
}

// Unreact removes the user's reaction.
func (m *Manager) Unreact(ctx context.Context, chat *model.Chat, msg *model.Message, key string) error {
	reactionEvt, err := m.store.FindOwnReaction(ctx, msg.ID, key)
	if err != nil {
		return nil
	}
	if _, err = m.store.RemoveReaction(ctx, reactionEvt); err != nil {
		return err
	}
	target := id.EventID(reactionEvt)
	return m.queue(chat, &event.Event{
		Type: event.EventRedaction, Redacts: target,
		Content: event.Content{Parsed: &event.RedactionEventContent{Redacts: target}},
	})
}

// MarkRead sends a read receipt for the newest message.
func (m *Manager) MarkRead(ctx context.Context, chat *model.Chat) error {
	last, _, err := m.store.LastMessageID(ctx, chat.ID)
	if err != nil {
		return nil
	}
	receipt := event.ReceiptEventContent{
		EventIDFromMessage(last): {event.ReceiptTypeRead: {userMXID: {Timestamp: time.Now()}}},
	}
	return m.queue(chat, &event.Event{Type: event.EphemeralEventReceipt, Content: event.Content{Parsed: &receipt}})
}

// Typing tells the network whether the user is typing.
func (m *Manager) Typing(_ context.Context, chat *model.Chat, typing bool) error {
	users := []id.UserID{}
	if typing {
		users = append(users, userMXID)
	}
	return m.queue(chat, &event.Event{Type: event.EphemeralEventTyping, Content: event.Content{Parsed: &event.TypingEventContent{UserIDs: users}}})
}
