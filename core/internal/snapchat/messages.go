package snapchat

import (
	"cmp"
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"slices"
	"time"

	"maunium.net/go/mautrix/bridgev2"
	"maunium.net/go/mautrix/bridgev2/database"
	"maunium.net/go/mautrix/bridgev2/networkid"
	"maunium.net/go/mautrix/bridgev2/simplevent"
	"maunium.net/go/mautrix/event"
)

const (
	// A sent message gets its number from the server, a moment after the page says it is sent.
	findTries = 10
	// maxRetries is how often a chat is read again because a message was not decrypted yet.
	maxRetries = 4
	// justRead marks a chat whose messages were read a moment ago. syncChat then notes up to where.
	justRead = -1
)

// findEvery is a variable so that tests do not wait.
var findEvery = 500 * time.Millisecond

func (c *client) fetch(ctx context.Context, chat, before string) (*pageHistory, error) {
	var h pageHistory
	if err := c.call(ctx, "messages", args{"chat": chat, "before": before}, &h); err != nil {
		return nil, err
	}
	c.learn(h.Users)
	slices.SortFunc(h.Messages, func(a, b pageMessage) int { return cmp.Compare(a.number(), b.number()) })
	return &h, nil
}

// state returns what is known of a chat. The caller holds c.mu.
func (c *client) state(chat string) *chatState {
	st := c.chats[chat]
	if st == nil {
		st = &chatState{seen: map[int64]seenMessage{}, readBy: map[string]int64{}}
		c.chats[chat] = st
	}
	return st
}

// convert makes a message for Atrium, or nil for one that has nothing to show.
func (c *client) convert(ctx context.Context, chat string, m *pageMessage, retention *int64) *bridgev2.ConvertedMessage {
	text, typ, ok := render(m.Kind, m.Content)
	if !ok || m.State != stateCommitted {
		return nil
	}
	out := &bridgev2.ConvertedMessage{Parts: c.fileParts(ctx, chat, m)}
	if len(out.Parts) == 0 {
		out.Parts = []*bridgev2.ConvertedMessagePart{{
			Type: event.EventMessage, Content: &event.MessageEventContent{MsgType: typ, Body: text},
		}}
	} else if typ == event.MsgText {
		out.Parts[0].Content.Body = text
	}
	if m.ReplyTo != "" {
		out.ReplyTo = &networkid.MessageOptionalPartID{MessageID: messageID(chat, m.ReplyTo)}
	}
	if !m.Saved && retention != nil && *retention >= 0 {
		out.Disappear = database.DisappearingSetting{
			Type: event.DisappearingTypeAfterRead, Timer: max(time.Duration(*retention)*time.Second, afterViewing),
		}
	}
	return out
}

func fingerprint(m *pageMessage) seenMessage {
	text, _, _ := render(m.Kind, m.Content)
	return seenMessage{kind: m.Kind, print: text, reactions: fmt.Sprint(m.Reactions)}
}

// same reports whether the content is the same. Reactions are passed on by themselves.
func (s seenMessage) same(other seenMessage) bool {
	return s.kind == other.kind && s.print == other.print
}

// --- receiving --------------------------------------------------------------------

// syncChat makes sure a chat exists and fetches messages when something happened since last time.
func (c *client) syncChat(chat *pageChat) {
	updated := chat.Updated
	var synced int64
	info := c.chatInfo(chat)
	c.login.QueueRemoteEvent(&simplevent.ChatResync{
		EventMeta: simplevent.EventMeta{
			Type: bridgev2.RemoteEventChatResync, PortalKey: c.portalKey(chat.ID), CreatePortal: true,
			PostHandleFunc: func(ctx context.Context, portal *bridgev2.Portal) {
				// Reading the chat was part of handling this event, see FetchMessages.
				if meta := portal.Metadata.(*portalMetadata); meta.Synced == justRead {
					meta.Synced = updated
					if err := portal.Save(ctx); err != nil {
						c.login.Log.Err(err).Msg("Could not save a chat")
					}
				}
			},
		},
		GetChatInfoFunc: func(_ context.Context, portal *bridgev2.Portal) (*bridgev2.ChatInfo, error) {
			synced = portal.Metadata.(*portalMetadata).Synced
			return info, nil
		},
		CheckNeedsBackfillFunc: func(_ context.Context, latest *database.Message) (bool, error) {
			return latest == nil || updated > synced, nil
		},
	})
}

// handleChat passes on what changed in a chat. The page sends the latest messages every time.
func (c *client) handleChat(ctx context.Context, h *pageHistory) {
	chat := h.Chat.ID
	portal, err := c.conn.br.GetExistingPortalByKey(ctx, c.portalKey(chat))
	if err != nil {
		c.login.Log.Err(err).Msg("Could not look up a chat")
		return
	}
	if portal == nil || portal.MXID == "" {
		c.syncChat(h.Chat)
		return
	}
	c.mu.Lock()
	st := c.state(chat)
	if st.sending > 0 {
		st.waiting = h
		c.mu.Unlock()
		return
	}
	events, retry := c.changes(ctx, st, h)
	c.mu.Unlock()
	c.login.QueueRemoteEvent(&simplevent.ChatInfoChange{
		EventMeta:      simplevent.EventMeta{Type: bridgev2.RemoteEventChatInfoChange, PortalKey: c.portalKey(chat)},
		ChatInfoChange: &bridgev2.ChatInfoChange{ChatInfo: c.chatInfo(h.Chat)},
	})
	for _, e := range events {
		c.login.QueueRemoteEvent(e)
	}
	if retry > 0 {
		time.AfterFunc(retry, func() {
			if ctx.Err() != nil {
				return
			}
			if again, err := c.fetch(ctx, chat, ""); err == nil && again.Chat != nil {
				c.handleChat(ctx, again)
			}
		})
	}
}

// changes compares the messages of a chat with what was passed on before. The caller holds c.mu.
func (c *client) changes(ctx context.Context, st *chatState, h *pageHistory) (events []bridgev2.RemoteEvent, retry time.Duration) {
	chat := h.Chat.ID
	slices.SortFunc(h.Messages, func(a, b pageMessage) int { return cmp.Compare(a.number(), b.number()) })
	pending := false
	readBy := map[string]int64{}
	var reacted []bridgev2.RemoteEvent
	for i := range h.Messages {
		m := &h.Messages[i]
		n := m.number()
		if m.State == statePendingDecryption {
			pending = true
		}
		if n == 0 || m.State != stateCommitted {
			continue
		}
		for _, id := range m.SeenBy {
			if id != m.Sender {
				readBy[id] = n
			}
		}
		now := fingerprint(m)
		before, known := st.seen[n]
		if known && before == now {
			continue
		}
		st.seen[n] = now
		if before.reactions != now.reactions && (known || len(m.Reactions) > 0) {
			reacted = append(reacted, c.reactionSync(chat, m))
		}
		if known && before.same(now) {
			continue
		}
		meta := simplevent.EventMeta{PortalKey: c.portalKey(chat), Sender: c.sender(m.Sender), Timestamp: m.time()}
		if !known {
			if m.Sender == c.me() && st.match(now.print) {
				continue
			}
			if msg := c.convert(ctx, chat, m, h.Chat.Retention); msg != nil {
				events = append(events, &simplevent.PreConvertedMessage{
					EventMeta: meta.WithType(bridgev2.RemoteEventMessage).WithStreamOrder(n), Data: msg, ID: messageID(chat, m.ID),
				})
			}
			continue
		}
		meta.Timestamp = time.Now()
		if m.Kind == kindStatus {
			events = append(events, &simplevent.MessageRemove{
				EventMeta: meta.WithType(bridgev2.RemoteEventMessageRemove), TargetMessage: messageID(chat, m.ID),
			})
		} else if msg := c.convert(ctx, chat, m, h.Chat.Retention); msg != nil {
			events = append(events, &simplevent.Message[*bridgev2.ConvertedMessage]{
				EventMeta: meta.WithType(bridgev2.RemoteEventEdit), Data: msg,
				ID: messageID(chat, m.ID), TargetMessage: messageID(chat, m.ID), ConvertEditFunc: convertEdit,
			})
		}
	}
	// The message itself may be new, so it goes first.
	events = append(events, reacted...)
	for id, n := range readBy {
		if n <= st.readBy[id] {
			continue
		}
		st.readBy[id] = n
		events = append(events, &simplevent.Receipt{
			EventMeta: simplevent.EventMeta{
				Type: bridgev2.RemoteEventReadReceipt, PortalKey: c.portalKey(chat), Sender: c.sender(id),
			},
			LastTarget: messageID(chat, formatNumber(n)),
		})
	}
	if !pending {
		st.retries = 0
	} else if st.retries < maxRetries {
		st.retries++
		retry = time.Duration(st.retries) * 3 * time.Second
	}
	return events, retry
}

func convertEdit(_ context.Context, _ *bridgev2.Portal, _ bridgev2.MatrixAPI, existing []*database.Message, msg *bridgev2.ConvertedMessage) (*bridgev2.ConvertedEdit, error) {
	if len(existing) == 0 {
		return nil, bridgev2.ErrIgnoringRemoteEvent
	}
	return &bridgev2.ConvertedEdit{ModifiedParts: []*bridgev2.ConvertedEditPart{msg.Parts[0].ToEditPart(existing[0])}}, nil
}

// match reports whether this is a sent message that could not be found right after sending.
func (st *chatState) match(text string) bool {
	i := slices.Index(st.unmatched, text)
	if i < 0 {
		return false
	}
	st.unmatched = slices.Delete(st.unmatched, i, i+1)
	return true
}

// FetchMessages reads the history of a chat.
func (c *client) FetchMessages(ctx context.Context, p bridgev2.FetchMessagesParams) (*bridgev2.FetchMessagesResponse, error) {
	chat := string(p.Portal.ID)
	meta := p.Portal.Metadata.(*portalMetadata)
	var anchor int64
	if p.AnchorMessage != nil {
		if s, ok := messageNumber(p.AnchorMessage.ID); ok {
			anchor = parseNumber(s)
		}
	}
	out := &bridgev2.FetchMessagesResponse{Forward: p.Forward}
	before := string(p.Cursor)
	if !p.Forward && before == "" && anchor > 0 {
		before = formatNumber(anchor)
	}
	for {
		h, err := c.fetch(ctx, chat, before)
		if err != nil {
			return nil, err
		}
		if h.Chat != nil && h.Chat.Retention != nil {
			meta.Retention = h.Chat.Retention
		}
		var page []*bridgev2.BackfillMessage
		oldest := int64(0)
		c.mu.Lock()
		st := c.state(chat)
		for i := range h.Messages {
			m := &h.Messages[i]
			n := m.number()
			if n == 0 {
				continue
			}
			if oldest == 0 {
				oldest = n
			}
			if p.Forward && n <= anchor {
				continue
			}
			msg := c.convert(ctx, chat, m, meta.Retention)
			if msg == nil {
				continue
			}
			st.seen[n] = fingerprint(m)
			page = append(page, &bridgev2.BackfillMessage{
				ConvertedMessage: msg, Sender: c.sender(m.Sender), ID: messageID(chat, m.ID), Timestamp: m.time(), StreamOrder: n,
				Reactions: c.reactions(m),
			})
			out.MarkRead = m.Sender == c.me() || slices.Contains(m.SeenBy, c.me())
		}
		c.mu.Unlock()
		out.Messages = append(page, out.Messages...)
		// A page that does not get any further back would come again for ever.
		out.HasMore = h.More && oldest > 0 && (before == "" || oldest < parseNumber(before))
		if out.HasMore {
			before = formatNumber(oldest)
			out.Cursor = networkid.PaginationCursor(before)
		}
		// Going back is one page at a time. Catching up goes on until it meets the last known message.
		if !out.HasMore || !p.Forward || anchor == 0 || oldest <= anchor || len(out.Messages) >= p.Count {
			break
		}
	}
	if p.Forward {
		out.HasMore, out.Cursor = false, ""
		meta.Synced = justRead
	} else {
		out.MarkRead = false
	}
	return out, nil
}

// --- sending ------------------------------------------------------------------------

func (c *client) HandleMatrixMessage(ctx context.Context, msg *bridgev2.MatrixMessage) (*bridgev2.MatrixMessageResponse, error) {
	switch msg.Content.MsgType {
	case event.MsgText, event.MsgNotice, event.MsgEmote:
	default:
		return nil, bridgev2.ErrUnsupportedMessageType
	}
	chat, text := string(msg.Portal.ID), msg.Content.Body
	in := args{"chat": chat, "text": text}
	if msg.ReplyTo != nil {
		if n, ok := messageNumber(msg.ReplyTo.ID); ok {
			in["replyTo"] = n
		}
	}
	c.mu.Lock()
	c.state(chat).sending++
	c.mu.Unlock()
	defer c.sent(chat)

	last, err := c.fetch(ctx, chat, "")
	if err != nil {
		return nil, err
	}
	var newest int64
	for i := range last.Messages {
		if m := &last.Messages[i]; m.State == stateCommitted {
			newest = max(newest, m.number())
		}
	}
	if err = c.call(ctx, "send", in, nil); err != nil {
		return nil, err
	}
	db := &database.Message{SenderID: networkid.UserID(c.me()), Timestamp: time.Now()}
	if m := c.findSent(ctx, chat, text, newest); m != nil {
		db.ID, db.Timestamp = messageID(chat, m.ID), m.time()
		return &bridgev2.MatrixMessageResponse{DB: db, StreamOrder: m.number()}, nil
	}
	// The message is on its way, so an error would only make the user send it twice.
	random := make([]byte, 8)
	_, _ = rand.Read(random)
	db.ID = messageID(chat, "x"+hex.EncodeToString(random))
	c.mu.Lock()
	st := c.state(chat)
	st.unmatched = append(st.unmatched, text)
	c.mu.Unlock()
	return &bridgev2.MatrixMessageResponse{DB: db}, nil
}

func (c *client) findSent(ctx context.Context, chat, text string, after int64) *pageMessage {
	for range findTries {
		h, err := c.fetch(ctx, chat, "")
		if err != nil {
			return nil
		}
		for i := range h.Messages {
			m := &h.Messages[i]
			if now := fingerprint(m); m.number() > after && m.State == stateCommitted && m.Sender == c.me() && m.Kind == kindChat && now.print == text {
				c.mu.Lock()
				c.state(chat).seen[m.number()] = now
				c.mu.Unlock()
				return m
			}
		}
		select {
		case <-ctx.Done():
			return nil
		case <-time.After(findEvery):
		}
	}
	return nil
}

// sent handles the changes that waited for a message to go out.
func (c *client) sent(chat string) {
	c.mu.Lock()
	st := c.state(chat)
	st.sending--
	var h *pageHistory
	if st.sending == 0 {
		h, st.waiting = st.waiting, nil
	}
	c.mu.Unlock()
	if h != nil {
		// In a goroutine: this runs in the queue of the chat, where the changes have to go too.
		go c.handleChat(c.conn.br.BackgroundCtx, h)
	}
}

func (c *client) HandleMatrixMessageRemove(ctx context.Context, msg *bridgev2.MatrixMessageRemove) error {
	n, ok := messageNumber(msg.TargetMessage.ID)
	if !ok {
		return errors.New("snapchat has not confirmed this message, delete it in Snapchat itself")
	}
	if string(msg.TargetMessage.SenderID) != c.me() {
		return errors.New("snapchat only deletes messages you sent yourself")
	}
	return c.call(ctx, "erase", args{"chat": string(msg.Portal.ID), "id": n}, nil)
}

func (c *client) HandleMatrixReadReceipt(ctx context.Context, msg *bridgev2.MatrixReadReceipt) error {
	target := msg.ExactMessage
	if target == nil {
		var err error
		target, err = c.conn.br.DB.Message.GetLastPartAtOrBeforeTime(ctx, msg.Portal.PortalKey, msg.ReadUpTo)
		if err != nil || target == nil {
			return err
		}
	}
	s, ok := messageNumber(target.ID)
	if !ok {
		return nil
	}
	chat := string(msg.Portal.ID)
	n := c.readable(chat, parseNumber(s))
	if n == 0 {
		return nil
	}
	return c.call(ctx, "read", args{"chat": chat, "id": formatNumber(n)}, nil)
}

// readable returns the last message up to n that Atrium showed. A Snap does not count: only its
// card is visible here, and the sender must not hear that it was opened.
func (c *client) readable(chat string, n int64) int64 {
	c.mu.Lock()
	defer c.mu.Unlock()
	seen := c.state(chat).seen
	if m, ok := seen[n]; !ok || (m.kind != kindSnap && m.kind != kindTinySnap) {
		return n
	}
	var last int64
	for i, m := range seen {
		if i < n && i > last && m.kind != kindSnap && m.kind != kindTinySnap {
			last = i
		}
	}
	return last
}

func (c *client) HandleMatrixTyping(ctx context.Context, msg *bridgev2.MatrixTyping) error {
	if !msg.IsTyping {
		return nil
	}
	return c.call(ctx, "typing", args{"chat": string(msg.Portal.ID)}, nil)
}
