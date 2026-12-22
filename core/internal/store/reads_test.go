package store

import (
	"testing"
)

func TestMessageReads(t *testing.T) {
	s := open(t)
	ctx := t.Context()
	if _, err := s.ResolveChat(ctx, "!r:x", ChatMeta{AccountID: "a", Network: "whatsapp", Kind: "group", Title: "Group"}); err != nil {
		t.Fatal(err)
	}
	chat := ChatIDFromRoom("!r:x")
	for i, id := range []string{"m1", "m2", "m3"} {
		if _, err := s.InsertMessage(ctx, NewMessage{ID: id, ChatID: chat, IsMe: true, Timestamp: int64(i+1) * 1000, Text: id, Status: "sent"}); err != nil {
			t.Fatal(err)
		}
	}
	// The first receipt names m1; the next one, later, covers m2 and m3 together.
	for _, r := range []struct{ ts, at int64 }{{1000, 5000}, {3000, 9000}, {2000, 9500}} {
		if err := s.SetReceipt(ctx, chat, "sanne", r.ts, r.at); err != nil {
			t.Fatal(err)
		}
	}
	// Someone whose first receipt is for m3: when they read the older ones is not known.
	if err := s.SetReceipt(ctx, chat, "tom", 3000, 9900); err != nil {
		t.Fatal(err)
	}
	want := map[string]map[string]int64{
		"m1": {"sanne": 5000, "tom": 0},
		"m2": {"sanne": 9000, "tom": 0},
		"m3": {"sanne": 9000, "tom": 9900},
	}
	for id, people := range want {
		reads, err := s.MessageReads(ctx, id)
		if err != nil {
			t.Fatal(err)
		}
		if len(reads) != len(people) {
			t.Fatalf("%s: %d readers, want %d", id, len(reads), len(people))
		}
		for _, r := range reads {
			if r.ReadAt != people[r.PersonID] {
				t.Errorf("%s read by %s at %d, want %d", id, r.PersonID, r.ReadAt, people[r.PersonID])
			}
		}
	}
	list, err := s.Receipts(ctx, chat)
	if err != nil || len(list) != 2 || list[0].ReadAt == 0 {
		t.Fatalf("receipts %+v, %v", list, err)
	}
}
