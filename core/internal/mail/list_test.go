package mail

import (
	"cmp"
	"fmt"
	"slices"
	"testing"
)

// A page is made of the newest mail of each folder, so mail of the same moment in several folders
// may not get lost or come twice where one page ends.
func TestListOfSeveralFolders(t *testing.T) {
	s := open(t, t.TempDir())
	for _, q := range []string{
		`INSERT INTO mailboxes (id, kind, provider, name, email, position, sender) VALUES ('m', 'imap', 'imap', 'Work', 'a@example.com', 1, ''), ('n', 'imap', 'imap', 'Home', 'b@example.com', 2, '')`,
		`INSERT INTO folders (id, mailbox_id, path, name, role, filled_at) VALUES ('i', 'm', 'INBOX', 'INBOX', 'inbox', 1), ('s', 'm', 'Sent', 'Sent', 'sent', 1), ('j', 'n', 'INBOX', 'INBOX', 'inbox', 1)`,
	} {
		if _, err := s.db.w.Exec(q); err != nil {
			t.Fatal(err)
		}
	}
	var all []Message
	for i := range 90 {
		folder, box := [3]string{"i", "s", "j"}[i%3], [3]string{"m", "m", "n"}[i%3]
		all = append(all, Message{ID: fmt.Sprintf("e%02d", i), MailboxID: box, FolderID: folder, uid: uint32(i + 1), Subject: "Hi", Date: int64(1_700_000_000_000 + i/20), Unread: i%4 == 0, Starred: i%5 == 0})
	}
	if _, err := s.db.putMessages(t.Context(), all); err != nil {
		t.Fatal(err)
	}
	slices.SortFunc(all, func(a, b Message) int { return cmp.Or(cmp.Compare(b.Date, a.Date), cmp.Compare(b.ID, a.ID)) })
	for _, c := range []struct {
		q    Query
		want func(m Message) bool
	}{
		{Query{}, func(m Message) bool { return m.FolderID != "s" }},
		{Query{MailboxID: "n"}, func(m Message) bool { return m.FolderID == "j" }},
		{Query{Role: "sent"}, func(m Message) bool { return m.FolderID == "s" }},
		{Query{Role: "sent", MailboxID: "n"}, func(Message) bool { return false }},
		{Query{Unread: true}, func(m Message) bool { return m.FolderID != "s" && m.Unread }},
		{Query{Starred: true, MailboxID: "m"}, func(m Message) bool { return m.FolderID == "i" && m.Starred }},
		{Query{FolderID: "i"}, func(m Message) bool { return m.FolderID == "i" }},
	} {
		var want, got []string
		for _, m := range all {
			if c.want(m) {
				want = append(want, m.ID)
			}
		}
		for q := c.q; ; {
			q.Limit = 7
			page, err := s.db.list(t.Context(), q)
			if err != nil {
				t.Fatal(err)
			}
			for _, m := range page.Messages {
				got = append(got, m.ID)
				q.Before, q.BeforeID = m.Date, m.ID
			}
			if !page.More {
				break
			}
		}
		if !slices.Equal(got, want) {
			t.Errorf("%+v:\n%v, not\n%v", c.q, got, want)
		}
	}
}
