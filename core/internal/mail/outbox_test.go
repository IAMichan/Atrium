package mail

import (
	"context"
	"errors"
	"strings"
	"testing"
	"time"

	"github.com/rs/zerolog"

	"github.com/IAMichan/atrium/core/internal/events"
)

func (p *provider) sentCount() int { p.mu.Lock(); defer p.mu.Unlock(); return len(p.sent) }

func (s *Service) mustOutbox(t *testing.T) []Planned {
	t.Helper()
	l, err := s.Outbox(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	return l
}

func inAn(d time.Duration) int64 { return time.Now().Add(d).UnixMilli() }

func TestSendLater(t *testing.T) {
	p := startProvider(t, modern...)
	p.deliver(t, "INBOX", "References: <root@example.com>\n"+plainMail("Ann <ann@example.com>", "Question", "How?"))
	s := open(t, t.TempDir())
	m := p.add(t, s)
	eventually(t, "the message", func() bool { return len(s.mustList(t, Query{})) == 1 })
	orig := s.mustList(t, Query{})[0].ID
	mail := Outgoing{MailboxID: m.ID, To: []Address{{"Ann", "ann@example.com"}}, Subject: "Re: Question", Text: "First", ReplyTo: orig, Files: []OutputFile{{"a.txt", "text/plain", []byte("one")}, {"b.txt", "text/plain", []byte("two")}}}
	o, err := s.Schedule(t.Context(), mail, inAn(time.Hour))
	if err != nil {
		t.Fatal(err)
	}
	if o.State != OutWaiting || len(o.Files) != 2 || o.Files[1].Size != 3 || o.Mail.Files != nil {
		t.Errorf("planned: %+v", o)
	}
	// What it answers moves away before it goes out.
	if err = s.Move(t.Context(), []string{orig}, RoleTrash, ""); err != nil {
		t.Fatal(err)
	}
	changed := mail
	changed.Text, changed.Files = "Second", []OutputFile{{"c.txt", "text/plain", []byte("three")}}
	if o, err = s.ChangePlanned(t.Context(), o.ID, PlannedPatch{Mail: &changed, KeepFiles: &[]int{1}}); err != nil {
		t.Fatal(err)
	}
	if len(o.Files) != 2 || o.Files[0].Name != "b.txt" || o.Files[1].Name != "c.txt" {
		t.Errorf("files: %+v", o.Files)
	}
	if _, err = s.ChangePlanned(t.Context(), o.ID, PlannedPatch{SendAt: new(int64), Rev: o.Rev - 1}); err == nil {
		t.Error("an old version was changed")
	}
	if p.sentCount() != 0 {
		t.Fatal("it went out too early")
	}
	soon := inAn(150 * time.Millisecond)
	if _, err = s.ChangePlanned(t.Context(), o.ID, PlannedPatch{SendAt: &soon}); err != nil {
		t.Fatal(err)
	}
	eventually(t, "the mail to go out", func() bool { return p.sentCount() == 1 && len(s.mustOutbox(t)) == 0 })
	if time.Now().UnixMilli() < soon {
		t.Error("it went out before its time")
	}
	p.mu.Lock()
	raw := string(p.sent[0])
	p.mu.Unlock()
	got := parse([]byte(raw))
	if !strings.HasPrefix(got.text, "Second") || len(got.files) != 2 || !strings.Contains(raw, "In-Reply-To: <Question@example.com>") || !strings.Contains(raw, "<root@example.com>") {
		t.Errorf("sent: %s", raw)
	}

	// Cancelling, and sending now.
	if o, err = s.Schedule(t.Context(), Outgoing{MailboxID: m.ID, To: mail.To, Subject: "Never", Text: "x"}, inAn(time.Hour)); err != nil {
		t.Fatal(err)
	}
	if err = s.CancelPlanned(t.Context(), o.ID, true); err != nil {
		t.Fatal(err)
	}
	if l := s.mustList(t, Query{Role: RoleDrafts}); len(l) != 1 || l[0].Subject != "Never" {
		t.Errorf("drafts: %+v", l)
	}
	if err = s.CancelPlanned(t.Context(), o.ID, false); !errors.Is(err, ErrNotFound) {
		t.Errorf("cancelled twice: %v", err)
	}
	if o, err = s.Schedule(t.Context(), Outgoing{MailboxID: m.ID, To: mail.To, Subject: "Now", Text: "x"}, inAn(time.Hour)); err != nil {
		t.Fatal(err)
	}
	if err = s.SendPlanned(t.Context(), o.ID, 0); err != nil || p.sentCount() != 2 {
		t.Errorf("send now: %v, %d sent", err, p.sentCount())
	}
	if _, err = s.Schedule(t.Context(), Outgoing{MailboxID: m.ID, Text: "x"}, inAn(time.Hour)); err == nil {
		t.Error("a mail to nobody was planned")
	}
}

func TestTheOutboxSurvivesARestart(t *testing.T) {
	p := startProvider(t, modern...)
	dir := t.TempDir()
	ctx, cancel := context.WithCancel(context.Background())
	s, err := Open(ctx, Options{Log: zerolog.Nop(), Hub: events.NewHub(), Dir: dir})
	if err != nil {
		t.Fatal(err)
	}
	if err = s.Start(ctx); err != nil {
		t.Fatal(err)
	}
	m := p.add(t, s)
	plan := func(subject string, at int64) string {
		o, err := s.Schedule(ctx, Outgoing{MailboxID: m.ID, To: []Address{{"", "x@example.com"}}, Subject: subject, Text: "x"}, at)
		if err != nil {
			t.Fatal(err)
		}
		return o.ID
	}
	due, halfway, arrived := plan("Due", inAn(time.Hour)), plan("Halfway", inAn(time.Hour)), plan("Arrived", inAn(time.Hour))
	// The program stops while two of them are being sent. One of those did arrive.
	for id, messageID := range map[string]string{halfway: "halfway@example.com", arrived: "arrived@example.com"} {
		if _, err = s.db.w.Exec(`UPDATE outbox SET state = 'sending', message_id = ?, send_at = 1 WHERE id = ?`, messageID, id); err != nil {
			t.Fatal(err)
		}
	}
	if _, err = s.db.w.Exec(`UPDATE outbox SET send_at = 1 WHERE id = ?`, due); err != nil {
		t.Fatal(err)
	}
	cancel()
	_ = s.Close()
	p.deliver(t, "Sent", plainMail(me, "arrived", "x"))

	s = open(t, dir)
	eventually(t, "the one that was due, and the one in the sent mail", func() bool { l := s.mustOutbox(t); return p.sentCount() == 1 && len(l) == 1 })
	left := s.mustOutbox(t)[0]
	if left.ID != halfway || left.State != OutUnsure {
		t.Fatalf("left: %+v", left)
	}
	for range 3 {
		s.tick(t.Context(), time.Now().Add(48*time.Hour))
	}
	time.Sleep(200 * time.Millisecond)
	if p.sentCount() != 1 || s.mustOutbox(t)[0].State != OutUnsure {
		t.Error("an unsure mail went out by itself")
	}
	if err = s.SendPlanned(t.Context(), halfway, 0); err != nil || p.sentCount() != 2 {
		t.Errorf("a person sends it again: %v", err)
	}
}

func TestSendingThatDoesNotWork(t *testing.T) {
	p := startProvider(t, modern...)
	s := open(t, t.TempDir())
	m := p.add(t, s)
	mail := Outgoing{MailboxID: m.ID, To: []Address{{"", "x@example.com"}}, Subject: "Hi", Text: "x"}
	p.refuse = true
	if _, err := s.Schedule(t.Context(), mail, 0); err != nil {
		t.Fatal(err)
	}
	eventually(t, "the refusal", func() bool { l := s.mustOutbox(t); return len(l) == 1 && l[0].State == OutFailed })
	o := s.mustOutbox(t)[0]
	if !strings.Contains(o.Error, "no such person") {
		t.Errorf("error: %q", o.Error)
	}
	// A server that is away is tried again.
	p.refuse = false
	if _, err := s.db.w.Exec(`UPDATE mailboxes SET smtp = '{"host":"localhost","port":1,"security":"tls"}'`); err != nil {
		t.Fatal(err)
	}
	// Right after the first try the outbox can still be holding it.
	eventually(t, "a second try", func() bool {
		err := s.SendPlanned(t.Context(), o.ID, 0)
		if err == nil {
			t.Fatal("it was sent to nowhere")
		}
		return !errors.Is(err, errBusy)
	})
	if o = s.mustOutbox(t)[0]; o.State != OutWaiting || o.Error == "" {
		t.Errorf("while the server is away: %+v", o)
	}
	if _, err := s.db.w.Exec(`UPDATE mailboxes SET smtp = ?`, serverJSON(p.out)); err != nil {
		t.Fatal(err)
	}
	s.tick(t.Context(), time.Now().Add(2*time.Minute))
	eventually(t, "the second try", func() bool { return p.sentCount() == 1 && len(s.mustOutbox(t)) == 0 })
}

// A connection that breaks after the text went over leaves doubt, and that is what it has to say.
func TestALostConnectionIsUnsure(t *testing.T) {
	p := startProvider(t, modern...)
	s := open(t, t.TempDir())
	m := p.add(t, s)
	p.mu.Lock()
	p.hangUp = true
	p.mu.Unlock()
	if _, err := s.Schedule(t.Context(), Outgoing{MailboxID: m.ID, To: []Address{{"", "x@example.com"}}, Subject: "Hi", Text: "x"}, 0); err != nil {
		t.Fatal(err)
	}
	eventually(t, "the doubt", func() bool { l := s.mustOutbox(t); return len(l) == 1 && l[0].State == OutUnsure })
	s.tick(t.Context(), time.Now().Add(time.Hour))
	time.Sleep(100 * time.Millisecond)
	if n := p.sentCount(); n != 1 {
		t.Errorf("the server got it %d times", n)
	}
}

func TestPlannedMailOfAWebMailbox(t *testing.T) {
	s := open(t, t.TempDir())
	box, err := s.Add(t.Context(), New{Provider: ProviderOutlook, Email: "a@org.example"})
	if err != nil {
		t.Fatal(err)
	}
	_, _, ch, stop := s.hub.Subscribe(0)
	defer stop()
	got := make(chan Job, 1)
	go func() {
		for e := range ch {
			if j, ok := e.Data.(Job); ok {
				got <- j
				_ = s.Jobs().Finish(j.ID, nil, "", false)
			}
		}
	}()
	if _, err = s.Schedule(t.Context(), Outgoing{MailboxID: box.ID, To: []Address{{"", "x@example.com"}}, Text: "Hi", RemindDays: 3}, 0); err == nil {
		t.Error("a reminder where answers cannot be seen")
	}
	if _, err = s.Schedule(t.Context(), Outgoing{MailboxID: box.ID, To: []Address{{"", "x@example.com"}}, Text: "Hi"}, 0); err != nil {
		t.Fatal(err)
	}
	if j := <-got; j.Action != JobSend || j.Mail.Text != "Hi" {
		t.Errorf("job: %+v", j)
	}
	eventually(t, "an empty outbox", func() bool { return len(s.mustOutbox(t)) == 0 })
}

// The app reads the people as a list, so there always is one.
func TestWaitingForAHiddenReceiver(t *testing.T) {
	p := startProvider(t, modern...)
	s := open(t, t.TempDir())
	m := p.add(t, s)
	if err := s.Send(t.Context(), Outgoing{MailboxID: m.ID, Bcc: []Address{{"", "Ann@example.com"}}, Subject: "Hidden", Text: "x", RemindDays: 3}); err != nil {
		t.Fatal(err)
	}
	l, err := s.FollowUps(t.Context())
	if err != nil || len(l) != 1 || len(l[0].People) != 1 || l[0].People[0] != "ann@example.com" {
		t.Errorf("waiting: %+v %v", l, err)
	}
	// Kept by a version that left the hidden receivers out.
	if _, err = s.db.w.ExecContext(t.Context(), "UPDATE followups SET people = 'null'"); err != nil {
		t.Fatal(err)
	}
	if l, err = s.FollowUps(t.Context()); err != nil || len(l) != 1 || l[0].People == nil {
		t.Errorf("without people: %+v %v", l, err)
	}
}

func TestWaitingForAnAnswer(t *testing.T) {
	p := startProvider(t, modern...)
	s := open(t, t.TempDir())
	m := p.add(t, s)
	send := func(to, subject string) {
		if err := s.Send(t.Context(), Outgoing{MailboxID: m.ID, To: []Address{{"", to}}, Subject: subject, Text: "x", RemindDays: 3}); err != nil {
			t.Fatal(err)
		}
	}
	open := func() (subjects []string) {
		l, err := s.FollowUps(t.Context())
		if err != nil {
			t.Fatal(err)
		}
		for _, f := range l {
			subjects = append(subjects, f.Subject+" "+f.State)
		}
		return subjects
	}
	send("ann@example.com", "By headers")
	send("bob@example.com", "By subject")
	send("cat@example.com", "Nobody")
	eventually(t, "copies with the sent mail", func() bool { return len(s.mustList(t, Query{Role: RoleSent})) == 3 })
	if l := open(); len(l) != 3 {
		t.Fatalf("waiting: %v", l)
	}
	var id string
	for _, o := range s.mustList(t, Query{Role: RoleSent}) {
		if o.Subject == "By headers" {
			id = o.messageID
		}
	}
	// An out of office is no answer, and neither is another subject of the same person.
	p.deliver(t, "INBOX", "In-Reply-To: <"+id+">\nAuto-Submitted: auto-replied\n"+plainMail("ann@example.com", "Re: By headers", "I am away"))
	p.deliver(t, "INBOX", plainMail("bob@example.com", "Something else", "x"))
	eventually(t, "both", func() bool { return len(s.mustList(t, Query{})) == 2 })
	if l := open(); len(l) != 3 {
		t.Fatalf("after no answers: %v", l)
	}
	p.deliver(t, "INBOX", "In-Reply-To: <"+id+">\n"+plainMail("colleague@example.com", "Re: By headers!", "For Ann: yes"))
	p.deliver(t, "INBOX", plainMail("Bob <BOB@example.com>", "RE: Antw: by Subject", "Yes"))
	eventually(t, "the end of two reminders", func() bool { return len(open()) == 1 })

	s.tick(t.Context(), time.Now().AddDate(0, 0, 2))
	if l := open(); l[0] != "Nobody waiting" {
		t.Errorf("too early: %v", l)
	}
	s.tick(t.Context(), time.Now().AddDate(0, 0, 4))
	eventually(t, "the reminder", func() bool { return open()[0] == "Nobody due" })
	f, _ := s.FollowUps(t.Context())
	if _, err := s.Refollow(t.Context(), f[0].ID, 2); err != nil || open()[0] != "Nobody waiting" {
		t.Errorf("a new time: %v %v", err, open())
	}
	// The answer is in the archive, which nobody looked at here.
	if err := p.user.Create("Archive", nil); err != nil {
		t.Fatal(err)
	}
	var sent string
	for _, o := range s.mustList(t, Query{Role: RoleSent}) {
		if o.Subject == "Nobody" {
			sent = o.messageID
			if _, err := s.Follow(t.Context(), o.ID, 0); err == nil {
				t.Error("0 days")
			}
		}
	}
	p.deliver(t, "Archive", "References: <"+sent+">\n"+plainMail("cat@example.com", "Re: Nobody", "Sorry, late"))
	w := s.worker(m.ID)
	if err := w.do(t.Context(), func() error { return w.syncFolders(t.Context()) }); err != nil {
		t.Fatal(err)
	}
	s.tick(t.Context(), time.Now().AddDate(0, 0, 4))
	eventually(t, "the answer in the archive", func() bool { return len(open()) == 0 })
}
