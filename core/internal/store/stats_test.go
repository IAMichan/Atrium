package store

import (
	"context"
	"fmt"
	"path/filepath"
	"testing"
	"time"

	"github.com/IAMichan/atrium/core/internal/events"
	"github.com/IAMichan/atrium/core/internal/model"
)

func TestStats(t *testing.T) {
	ctx := context.Background()
	s, err := Open(ctx, filepath.Join(t.TempDir(), "a.db"), events.NewHub())
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	loc := time.FixedZone("here", 3600)
	if _, err = s.UpsertAccount(ctx, "a", AccountPatch{Network: "whatsapp", State: model.StateConnected}); err != nil {
		t.Fatal(err)
	}
	chat := func(room, kind, other string) string {
		c, err := s.ResolveChat(ctx, room, ChatMeta{AccountID: "a", Network: "whatsapp", Kind: kind, Title: room, OtherRemoteID: other})
		if err != nil {
			t.Fatal(err)
		}
		return c.ID
	}
	for _, id := range []string{"noor", "noor2", "me"} {
		if _, err = s.UpsertIdentity(ctx, IdentityInput{Network: "whatsapp", RemoteID: id, AccountID: "a", Name: map[string]string{"noor": "Noor", "noor2": "Noor", "me": "Me"}[id], IsSelf: id == "me"}); err != nil {
			t.Fatal(err)
		}
	}
	if _, err = s.MergeContacts(ctx, []string{s.LookupContact(ctx, "whatsapp", "noor"), s.LookupContact(ctx, "whatsapp", "noor2")}); err != nil {
		t.Fatal(err)
	}
	dm, second, group, self := chat("!dm", "dm", "noor"), chat("!dm2", "dm", "noor2"), chat("!group", "group", ""), chat("!self", "dm", "me")
	n := 0
	say := func(chatID string, mine bool, at time.Time, text string, atts ...model.Attachment) {
		n++
		sender := "noor"
		if mine {
			sender = ""
		}
		kind := "text"
		if len(atts) > 0 {
			kind = "media"
		}
		if _, err := s.InsertMessage(ctx, NewMessage{ID: fmt.Sprintf("m%d", n), ChatID: chatID, SenderID: sender, SenderName: "Noor", IsMe: mine, Timestamp: at.UnixMilli(), Kind: kind, Text: text, Attachments: atts}); err != nil {
			t.Fatal(err)
		}
	}
	// Three days in a row at nine in the evening; an answer after a minute each time.
	for day := range 6 {
		if day == 3 {
			continue
		}
		at := time.Date(2026, 3, 2+day, 21, 0, 0, 0, loc)
		say(dm, false, at, "Hoe gaat het? 😀👍🏽")
		say(dm, false, at.Add(30*time.Second), "https://example.com/a/b")
		say(dm, true, at.Add(90*time.Second), "Goed 👍🏽 🇳🇱")
	}
	say(second, true, time.Date(2026, 4, 1, 8, 0, 0, 0, loc), "", model.Attachment{Kind: "image"}, model.Attachment{Kind: "audio", Voice: true, DurationMS: 4000})
	say(group, false, time.Date(2026, 5, 1, 8, 0, 0, 0, loc), "hallo")
	say(self, true, time.Date(2026, 5, 1, 8, 0, 0, 0, loc), "note to self")
	// New Year at home, still last year in Greenwich.
	say(dm, true, time.Date(2025, 1, 1, 0, 30, 0, 0, loc), "gelukkig nieuwjaar")

	y, err := s.YearStats(ctx, 2026, loc)
	if err != nil {
		t.Fatal(err)
	}
	if y.All.Total != 17 || y.All.Mine != 6 || y.PeopleCount != 1 || y.GroupCount != 1 || len(y.Years) != 2 || y.Years[1] != 2025 {
		t.Fatalf("got %+v", y)
	}
	p := y.People[0]
	if p.Title != "Noor" || len(p.ChatIDs) != 2 || p.Total != 16 || p.Mine != 6 || p.Photos != 1 || p.Voice != 1 || p.VoiceMS != 4000 {
		t.Errorf("Noor: %+v", p)
	}
	if p.Streak != (model.DayCount{Day: "2026-03-02", Count: 3}) || p.Busiest.Count != 3 || p.Hours[21] != 15 || p.Weekdays[0] != 3 {
		t.Errorf("days: %+v %+v %v %v", p.Streak, p.Busiest, p.Hours, p.Weekdays)
	}
	if p.MyReply != 90_000 || p.TheirReply != 0 || p.Starts != 6 || p.MyStarts != 1 {
		t.Errorf("answers: %d %d, starts %d %d", p.MyReply, p.TheirReply, p.Starts, p.MyStarts)
	}
	if p.Words != 3*5+5 || p.MyWords != 5 {
		t.Errorf("words: %d of which %d", p.Words, p.MyWords)
	}
	if len(p.Emojis) != 3 || p.Emojis[0] != (model.NameCount{Name: "👍🏽", Count: 10}) || p.MyEmojis[0].Name != "🇳🇱" {
		t.Errorf("emoji: %+v %+v", p.Emojis, p.MyEmojis)
	}
	if len(p.Months) != 2 || p.Months[0] != (model.MonthStats{Month: "2026-03", Total: 15, Mine: 5}) {
		t.Errorf("months: %+v", p.Months)
	}
	if g := y.Groups[0]; g.Total != 1 || len(g.People) != 1 || g.People[0].Name != "Noor" {
		t.Errorf("group: %+v", g)
	}
	all, err := s.ChatStats(ctx, []string{dm, second}, loc)
	if err != nil || all.Total != 17 || all.FirstAt != time.Date(2025, 1, 1, 0, 30, 0, 0, loc).UnixMilli() {
		t.Errorf("one person: %+v %v", all, err)
	}
	if every, err := s.YearStats(ctx, 0, loc); err != nil || every.All.Total != 18 {
		t.Errorf("all years: %+v %v", every, err)
	}
}
