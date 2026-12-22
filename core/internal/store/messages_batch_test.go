package store

import (
	"context"
	"fmt"
	"github.com/IAMichan/atrium/core/internal/model"
	"testing"
)

func TestInsertMessagesBatch(t *testing.T) {
	s, ctx := open(t), context.Background()
	c := dm(t, s, "whatsapp", "bob", "Bob")
	var batch []NewMessage
	for i := range 300 {
		batch = append(batch, NewMessage{ID: fmt.Sprintf("b%03d", i), ChatID: c.ID, SenderID: "bob", Timestamp: int64(1000 + i), Text: "old words"})
	}
	// Live messages count as unread, historical ones do not.
	batch = append(batch, NewMessage{ID: "live1", ChatID: c.ID, SenderID: "bob", Timestamp: 5000, Text: "hi", CountUnread: true})
	n, err := s.InsertMessages(ctx, batch)
	if err != nil || n != 301 {
		t.Fatalf("stored %d, err %v", n, err)
	}
	// Again: idempotent.
	if n, err = s.InsertMessages(ctx, batch); err != nil || n != 0 {
		t.Fatalf("second run stored %d, err %v", n, err)
	}
	got := must[*model.Chat](t)(s.GetChat(ctx, c.ID))
	if got.UnreadCount != 1 || got.LastActivityAt != 5000 {
		t.Fatalf("unread %d, activity %d", got.UnreadCount, got.LastActivityAt)
	}
	page, _, err := s.ListMessages(ctx, []string{c.ID}, 0, 50)
	if err != nil || len(page) < 50 {
		t.Fatalf("page %d, err %v", len(page), err)
	}
	found, err := s.SearchMessages(ctx, SearchQuery{Text: "words", Limit: 5})
	if err != nil || len(found) != 5 {
		t.Fatalf("search found %d, err %v", len(found), err)
	}
}

func TestImportedHistoryLeavesTheUnreadCountAlone(t *testing.T) {
	ctx := context.Background()
	s := open(t)
	chatID, err := s.EnsureChat(ctx, "!old:x")
	if err != nil {
		t.Fatal(err)
	}
	if _, err = s.InsertMessage(ctx, NewMessage{ID: "new", ChatID: chatID, SenderID: "b", Timestamp: 9000, Text: "new", CountUnread: true}); err != nil {
		t.Fatal(err)
	}
	n, err := s.InsertMessages(ctx, []NewMessage{
		{ID: "o1", ChatID: chatID, IsMe: true, Timestamp: 1000, Text: "mine"},
		{ID: "o2", ChatID: chatID, SenderID: "b", Timestamp: 2000, Text: "old"},
	})
	if err != nil || n != 2 {
		t.Fatalf("stored %d %v", n, err)
	}
	if c, _ := s.GetChat(ctx, chatID); c.UnreadCount != 1 || c.LastMessage.Text != "new" {
		t.Errorf("got %+v", c)
	}
}
