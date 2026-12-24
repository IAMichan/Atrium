package mail

import (
	"testing"
	"time"
)

func TestFoldersOfAWebMailboxInAtrium(t *testing.T) {
	s := open(t, t.TempDir())
	box := webBox(t, s)
	app := &webApp{lines: map[string][]WebRow{}}
	s.jobs.publish = func(j Job) { go app.answer(s, j) }
	now := time.Now().Add(-time.Hour)
	row := func(key string, days int) WebRow {
		return WebRow{Key: key, From: "Noor", Subject: key, Date: now.AddDate(0, 0, -days).UnixMilli(), Unread: true}
	}
	const inbox, ann = "Postvak IN", "Postvak IN > Ann"
	app.set(inbox, "Postvak IN", "", row("new", 0), row("gone", 1), row("old", 5))
	app.set(ann, "Ann", "", row("a1", 2), row("a2", 3))
	at := &archiveState{}
	for range 3 {
		if _, err := s.archiveStep(t.Context(), box, at); err != nil {
			t.Fatal(err)
		}
	}
	list := func(q Query) string { t.Helper(); return subjectsOf(s.mustList(t, q)) }

	// What the page shows now goes first, and the archive only adds what is older.
	if got := list(Query{MailboxID: box}); got != "" {
		t.Errorf("an inbox that nobody read: %s", got)
	}
	if err := s.PutWeb(t.Context(), box, WebPage{Messages: []WebRow{row("new", 0), row("mid", 2)}}); err != nil {
		t.Fatal(err)
	}
	if got := list(Query{MailboxID: box}); got != "new,mid,old" {
		t.Errorf("inbox: %s", got)
	}
	if got := list(Query{}); got != "new,mid" {
		t.Errorf("all inboxes: %s", got)
	}
	first := s.mustList(t, Query{MailboxID: box})[1]
	if got := list(Query{MailboxID: box, Before: first.Date, BeforeID: first.ID}); got != "old" {
		t.Errorf("next page: %s", got)
	}
	if got := list(Query{MailboxID: box, FolderID: ann}); got != "a1,a2" {
		t.Errorf("folder: %s", got)
	}
	if got := list(Query{FolderID: ann}); got != "" {
		t.Errorf("a path without its mailbox: %s", got)
	}
	if err := s.WebDone(t.Context(), box, "a1", Job{Action: JobSeen}); err != nil {
		t.Fatal(err)
	}
	if got := list(Query{MailboxID: box, FolderID: ann, Unread: true}); got != "a2" {
		t.Errorf("unread: %s", got)
	}

	// Opening it reads it again: one came, and one went away.
	app.lines[ann] = []WebRow{row("a3", 1), row("a1", 2)}
	if err := s.readTop(t.Context(), box, ann); err != nil {
		t.Fatal(err)
	}
	if got := list(Query{MailboxID: box, FolderID: ann}); got != "a3,a1" {
		t.Errorf("read again: %s", got)
	}
	for path, role := range map[string]string{"Inbox": RoleInbox, "Verzonden items": RoleSent, "Archief": RoleArchive, ann: "", "Archief 2024": ""} {
		if got := WebFolderRole(path); got != role {
			t.Errorf("%s: %q", path, got)
		}
	}
}
