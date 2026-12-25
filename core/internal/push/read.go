package push

import (
	"context"
	"strings"
	"time"
)

// takesReads says whether a browser can be told that a chat was read. Its page has to know about it.
// Safari takes the permission away from a page that gets something and shows nothing, and Firefox stops
// delivering after some of those, so there Atrium clears up when it opens.
func (d Device) takesReads() bool {
	u, err := d.check()
	return d.Reads && err == nil && !strings.HasSuffix(u.Hostname(), ".apple.com") && !strings.HasSuffix(u.Hostname(), ".mozilla.com")
}

// Read hears that a chat has nothing unread (store.OnRead), and takes its notification away in the
// browsers that got one. It is called often, so it only looks at what was told.
func (s *Service) Read(chatID string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.told[chatID] {
		delete(s.told, chatID)
		// Not right away: the notification itself may still be on its way.
		time.AfterFunc(settle, func() { s.tellRead(chatID) })
	}
}

func (s *Service) tellRead(chatID string) {
	if s.ctx.Err() != nil || !s.On() {
		return
	}
	ctx, cancel := context.WithTimeout(s.ctx, time.Minute)
	defer cancel()
	list, err := s.devices(ctx)
	if err != nil || len(list) == 0 {
		return
	}
	if chat, err := s.Store.GetChat(ctx, chatID); err == nil && chat.UnreadCount > 0 {
		s.mu.Lock()
		s.told[chatID] = true // something new came, and takes the place of the notification
		s.mu.Unlock()
		return
	}
	// With the topic of the chat it also takes the place of a message that a phone did not get yet.
	s.toAll(ctx, list, chatID, func(d Device) *note {
		if !d.takesReads() {
			return nil
		}
		return &note{Chat: chatID, Read: true}
	})
}
