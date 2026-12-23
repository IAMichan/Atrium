package mail

import (
	"fmt"
	"os"
	"strconv"
	"testing"
	"time"

	"github.com/emersion/go-imap/v2"
)

// TestSpeed measures the first sync of a large mailbox. It only runs when asked:
// MAIL_SPEED=5000 go test -run TestSpeed -v ./internal/mail
func TestSpeed(t *testing.T) {
	n, _ := strconv.Atoi(os.Getenv("MAIL_SPEED"))
	if n == 0 {
		t.Skip("set MAIL_SPEED to a number of messages")
	}
	p := startProvider(t, modern...)
	for i := range n {
		p.deliver(t, "INBOX", fmt.Sprintf("Authentication-Results: mx.example.com; dkim=pass header.d=shop%d.example; spf=pass; dmarc=pass header.from=shop%d.example\nReferences: <a%d@x> <b%d@x>\nList-Id: <news.shop%d.example>\nList-Unsubscribe: <https://shop%d.example/u/%d>\nList-Unsubscribe-Post: List-Unsubscribe=One-Click\n", i%50, i%50, i/3, i, i%50, i%50, i)+
			plainMail(fmt.Sprintf("Shop %d <news@shop%d.example>", i%50, i%50), fmt.Sprintf("Number %d", i), "Some text to read."), imap.FlagSeen)
	}
	s := open(t, t.TempDir())
	count := func() (n int) {
		_ = s.db.r.QueryRow(`SELECT COUNT(*) FROM messages`).Scan(&n)
		return n
	}
	start := time.Now()
	m := p.add(t, s)
	for count() < min(n, firstSync) {
		time.Sleep(2 * time.Millisecond)
	}
	t.Logf("first %d messages: %s", firstSync, time.Since(start).Round(time.Millisecond))
	start = time.Now()
	for count() < n {
		if _, err := s.Older(t.Context(), Query{MailboxID: m.ID}); err != nil {
			t.Fatal(err)
		}
	}
	t.Logf("all %d messages: %s", n, time.Since(start).Round(time.Millisecond))
	start = time.Now()
	for range 100 {
		s.mustList(t, Query{Limit: 100})
	}
	t.Logf("a page of the inbox: %s", (time.Since(start) / 100).Round(10*time.Microsecond))
}
