package mail

import (
	"bytes"
	"os"
	"path/filepath"
	"testing"
)

// A mailbox that is removed leaves no words of its mail in the files, also not those of the search.
func TestRemovedMailboxIsGoneFromTheDisk(t *testing.T) {
	p, dir := startProvider(t, modern...), t.TempDir()
	p.deliver(t, "INBOX", plainMail("pim@example.com", "Persimmon harvest", "The clementine is ripe."))
	s := open(t, dir)
	m := p.add(t, s)
	onDisk := func(word string) bool {
		for _, name := range []string{"mail.db", "mail.db-wal"} {
			if raw, _ := os.ReadFile(filepath.Join(dir, name)); bytes.Contains(bytes.ToLower(raw), []byte(word)) {
				return true
			}
		}
		return false
	}
	eventually(t, "the mail is on the disk", func() bool { return onDisk("persimmon") && onDisk("clementine") })
	if err := s.Drop(t.Context(), m.ID); err != nil {
		t.Fatal(err)
	}
	eventually(t, "nothing of it is left", func() bool { return !onDisk("persimmon") && !onDisk("clementine") })
}
