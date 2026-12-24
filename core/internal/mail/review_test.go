package mail

import (
	"fmt"
	"io"
	"net"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/emersion/go-imap/v2"
)

// gate sits before the IMAP server and can be shut.
type gate struct {
	mu    sync.Mutex
	shut  bool
	conns []net.Conn
}

func (p *provider) gate(t *testing.T) *gate {
	g := &gate{}
	target := fmt.Sprintf("127.0.0.1:%d", p.in.Port)
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = ln.Close() })
	p.in = &Server{"localhost", ln.Addr().(*net.TCPAddr).Port, SecurityTLS}
	go func() {
		for {
			c, err := ln.Accept()
			if err != nil {
				return
			}
			g.mu.Lock()
			if g.shut {
				g.mu.Unlock()
				_ = c.Close()
				continue
			}
			o, err := net.Dial("tcp", target)
			if err != nil {
				g.mu.Unlock()
				_ = c.Close()
				continue
			}
			g.conns = append(g.conns, c, o)
			g.mu.Unlock()
			go func() { _, _ = io.Copy(o, c); _ = o.Close(); _ = c.Close() }()
			go func() { _, _ = io.Copy(c, o); _ = o.Close(); _ = c.Close() }()
		}
	}()
	return g
}

func (g *gate) set(shut bool) {
	g.mu.Lock()
	defer g.mu.Unlock()
	g.shut = shut
	if shut {
		for _, c := range g.conns {
			_ = c.Close()
		}
		g.conns = nil
	}
}

func (s *Service) state(t *testing.T, id, want string) {
	eventually(t, "state "+want, func() bool { b, _ := s.Mailbox(t.Context(), id); return b.State == want })
}

func TestReviewSentCopy(t *testing.T) {
	p := startProvider(t, modern...)
	g := p.gate(t)
	s := open(t, t.TempDir())
	m := p.add(t, s)
	s.state(t, m.ID, StateConnected)
	g.set(true)
	s.state(t, m.ID, StateOffline)
	if _, err := s.Schedule(t.Context(), Outgoing{MailboxID: m.ID, To: []Address{{"", "x@example.com"}}, Subject: "Contract", Text: "x"}, 0); err != nil {
		t.Fatal(err)
	}
	eventually(t, "sent", func() bool { return p.sentCount() == 1 && len(s.mustOutbox(t)) == 0 })
	time.Sleep(time.Second)
	g.set(false)
	_, _ = s.Reconnect(t.Context(), m.ID)
	s.state(t, m.ID, StateConnected)
	eventually(t, "the copy", func() bool { return len(s.mustList(t, Query{Role: RoleSent})) == 1 })
	if got := p.subjects(t, "Sent"); !strings.Contains(got, "Contract") {
		t.Errorf("the mail went out, but there is no copy in Sent: %q", got)
	}
}

func TestLookingEndsThePauseAfterALostConnection(t *testing.T) {
	p := startProvider(t, modern...)
	g := p.gate(t)
	s := open(t, t.TempDir())
	m := p.add(t, s)
	s.state(t, m.ID, StateConnected)
	g.set(true)
	s.state(t, m.ID, StateOffline)
	time.Sleep(2500 * time.Millisecond) // the first try failed too, and the next one is 4 s later
	p.deliver(t, "INBOX", plainMail("ann@example.com", "Meanwhile", "a"))
	g.set(false)
	from := time.Now()
	if err := s.Refresh(t.Context(), Query{Role: RoleInbox}); err != nil {
		t.Fatal(err)
	}
	if l := s.mustList(t, Query{}); len(l) != 1 || time.Since(from) > 3*time.Second {
		t.Errorf("%d mails after %s", len(l), time.Since(from))
	}
	time.Sleep(300 * time.Millisecond)
	s.state(t, m.ID, StateConnected)
}

func TestReviewUIDValidity(t *testing.T) {
	p := startProvider(t, modern...)
	if err := p.user.Create("Work", nil); err != nil {
		t.Fatal(err)
	}
	p.deliver(t, "Work", plainMail("a@example.com", "Old one", "x"))
	s := open(t, t.TempDir())
	m := p.add(t, s)
	s.state(t, m.ID, StateConnected)
	folders, _ := s.Folders(t.Context(), m.ID)
	id := ""
	for _, f := range folders {
		if f.Name == "Work" {
			id = f.ID
		}
	}
	if err := s.Refresh(t.Context(), Query{FolderID: id}); err != nil {
		t.Fatal(err)
	}
	list := s.mustList(t, Query{FolderID: id})
	time.Sleep(300 * time.Millisecond) // it goes back to the inbox
	// Another program makes the folder again; the numbers start over.
	if err := p.user.Delete("Work"); err != nil {
		t.Fatal(err)
	}
	if err := p.user.Create("Work", nil); err != nil {
		t.Fatal(err)
	}
	p.deliver(t, "Work", plainMail("boss@example.com", "Something else", "x"))
	err := s.Move(t.Context(), []string{list[0].ID}, RoleTrash, "")
	if got := p.subjects(t, "Trash"); strings.Contains(got, "Something else") {
		t.Errorf("asked to throw away %q, thrown away: %q (error %v)", list[0].Subject, got, err)
	}
}

func TestReviewEmptyInboxRules(t *testing.T) {
	for _, before := range []int{1, 0} {
		p := startProvider(t, modern...)
		g := p.gate(t)
		for range before {
			p.deliver(t, "INBOX", plainMail("ann@example.com", "Kept", "x"))
		}
		s := open(t, t.TempDir())
		m := p.add(t, s)
		s.state(t, m.ID, StateConnected)
		if before > 0 {
			eventually(t, "first", func() bool { return len(s.mustList(t, Query{})) == 1 })
		}
		s.mustRule(t, Rule{When: When{From: []string{"spam@"}}, Then: Then{Move: RoleTrash}, Enabled: true})
		time.Sleep(500 * time.Millisecond)
		_, _, ch, stop := s.hub.Subscribe(s.hub.Seq())
		g.set(true)
		s.state(t, m.ID, StateOffline)
		p.deliver(t, "INBOX", plainMail("spam@example.com", "Buy", "x"))
		p.deliver(t, "INBOX", plainMail("noor@example.com", "Real", "x"))
		g.set(false)
		_, _ = s.Reconnect(t.Context(), m.ID)
		s.state(t, m.ID, StateConnected)
		eventually(t, "new", func() bool { return strings.Contains(fmt.Sprint(s.mustList(t, Query{})), "Real") })
		time.Sleep(700 * time.Millisecond)
		news := 0
		for len(ch) > 0 {
			if e := <-ch; e.Type == "mail.new" {
				news++
			}
		}
		stop()
		t.Logf("mails in the inbox before: %d -> Trash %q, INBOX %q, mail.new events %d", before, p.subjects(t, "Trash"), p.subjects(t, "INBOX"), news)
		if !strings.Contains(p.subjects(t, "Trash"), "Buy") || news == 0 {
			t.Errorf("with %d mails in the inbox before: rule or notification did not run", before)
		}
	}
}

func TestReviewRemovalDropsPlanned(t *testing.T) {
	p := startProvider(t, modern...)
	s := open(t, t.TempDir())
	m := p.add(t, s)
	s.state(t, m.ID, StateConnected)
	if _, err := s.Schedule(t.Context(), Outgoing{MailboxID: m.ID, To: []Address{{"", "x@example.com"}}, Subject: "Later", Text: "x"}, inAn(time.Hour)); err != nil {
		t.Fatal(err)
	}
	s.mustRule(t, Rule{MailboxID: m.ID, When: When{From: []string{"a@"}}, Then: Then{Star: true}, Enabled: true})
	_, _, ch, stop := s.hub.Subscribe(s.hub.Seq())
	defer stop()
	n := synced(*m)
	n.Place.Username = "someone"
	if _, err := s.AddSynced(t.Context(), n, m.ID); err != nil {
		t.Fatal(err)
	}
	time.Sleep(200 * time.Millisecond)
	told := false
	for len(ch) > 0 {
		if e := <-ch; e.Type == "mail.outbox" {
			told = true
		}
	}
	rules, _ := s.Rules(t.Context())
	if len(s.mustOutbox(t)) == 0 || len(rules) == 0 {
		t.Errorf("after a synced change of the username: planned mail %d, rules %d, told %v", len(s.mustOutbox(t)), len(rules), told)
	}
}

func TestReviewLongOff(t *testing.T) {
	p := startProvider(t, modern...)
	s := open(t, t.TempDir())
	m := p.add(t, s)
	o, err := s.Schedule(t.Context(), Outgoing{MailboxID: m.ID, To: []Address{{"", "x@example.com"}}, Subject: "Later", Text: "x"}, inAn(time.Hour))
	if err != nil {
		t.Fatal(err)
	}
	// The computer was off for four days and starts before the Wi-Fi is there.
	_, _ = s.db.w.Exec(`UPDATE mailboxes SET smtp = '{"host":"localhost","port":1,"security":"tls"}'`)
	_, _ = s.db.w.Exec(`UPDATE outbox SET send_at = ?`, time.Now().Add(-96*time.Hour).UnixMilli())
	s.nudge()
	eventually(t, "a try", func() bool { return s.mustOutbox(t)[0].Error != "" })
	if got := s.mustOutbox(t)[0]; got.State != OutWaiting {
		t.Errorf("after one failed connection: %s %q, first try, id %s", got.State, got.Error, o.ID)
	}
}

func TestReviewWebUnsure(t *testing.T) {
	s := open(t, t.TempDir())
	box, err := s.Add(t.Context(), New{Provider: ProviderOutlook, Email: "a@org.example"})
	if err != nil {
		t.Fatal(err)
	}
	_, _, ch, stop := s.hub.Subscribe(0)
	defer stop()
	go func() {
		for e := range ch {
			if j, ok := e.Data.(Job); ok {
				_ = s.Jobs().Finish(j.ID, nil, "Work did not show that the mail was sent. Look in your sent mail before you try again.", true)
			}
		}
	}()
	if _, err = s.Schedule(t.Context(), Outgoing{MailboxID: box.ID, To: []Address{{"", "x@example.com"}}, Text: "Hi"}, 0); err != nil {
		t.Fatal(err)
	}
	eventually(t, "an answer", func() bool { return s.mustOutbox(t)[0].Error != "" })
	if o := s.mustOutbox(t)[0]; o.State != OutUnsure {
		t.Errorf("maybe sent, but the state is %q", o.State)
	}
}

func TestReviewFlagRange(t *testing.T) {
	p := startProvider(t, modern...)
	const n = 4000
	for i := range n {
		p.deliver(t, "INBOX", plainMail("a@example.com", fmt.Sprintf("Number%d", i), "x"), imap.FlagSeen)
	}
	s := open(t, t.TempDir())
	m := p.add(t, s)
	s.state(t, m.ID, StateConnected)
	eventually(t, "first sync", func() bool { return len(s.mustList(t, Query{Limit: 200})) == 200 })
	f, _ := s.db.folderByRole(t.Context(), m.ID, RoleInbox)
	count := func() []string {
		probeFetch.Lock()
		probeFetch.sets = nil
		probeFetch.Unlock()
		if err := s.worker(m.ID).do(t.Context(), func() error { return s.worker(m.ID).syncFolder(t.Context(), f, true) }); err != nil {
			t.Fatal(err)
		}
		probeFetch.Lock()
		defer probeFetch.Unlock()
		return slices.Clone(probeFetch.sets)
	}
	if err := s.SearchServer(t.Context(), Query{Text: "Number0", MailboxID: m.ID, Role: RoleInbox}); err != nil {
		t.Fatal(err)
	}
	for _, set := range count() {
		if set == "flags 1:4000" {
			t.Errorf("one old message asks for the flags of all: %s", set)
		}
	}
}

func TestReviewDeepHTML(t *testing.T) {
	for _, unit := range []string{"<div>", "<a><p>", "<font><table>", "<svg><g>"} {
		start := time.Now()
		out, _ := cleanHTML(strings.Repeat(unit, 400_000/len(unit))+"the words", func(string) string { return "" })
		if !strings.Contains(out, "the words") || time.Since(start) > 5*time.Second {
			t.Errorf("%s: %d bytes in %s", unit, len(out), time.Since(start))
		}
	}
}

func TestReviewQuitAfterSend(t *testing.T) {
	p := startProvider(t, modern...)
	dir := t.TempDir()
	s := open(t, dir)
	m := p.add(t, s)
	s.state(t, m.ID, StateConnected)
	time.Sleep(300 * time.Millisecond)
	if err := s.Send(t.Context(), Outgoing{MailboxID: m.ID, To: []Address{{"", "x@example.com"}}, Subject: "Bye", Text: "x"}); err != nil {
		t.Fatal(err)
	}
	_ = s.Close()
	// Atrium starts again, with the same data.
	s = open(t, dir)
	s.state(t, m.ID, StateConnected)
	eventually(t, "the copy with the sent mail", func() bool {
		var left int
		_ = s.db.r.QueryRow(`SELECT COUNT(*) FROM sent_copies`).Scan(&left)
		return left == 0
	})
	if got := p.subjects(t, "Sent"); strings.Count(got, "Bye") != 1 {
		t.Errorf("sent, then closed: Sent has %q", got)
	}
}
