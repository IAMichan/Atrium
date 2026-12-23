package mail

import (
	"fmt"
	"strings"
	"testing"
	"time"

	"github.com/emersion/go-imap/v2"
)

func (s *Service) mustRule(t *testing.T, r Rule) *Rule {
	t.Helper()
	r.Enabled = true
	out, err := s.SaveRule(t.Context(), r)
	if err != nil {
		t.Fatal(err)
	}
	return out
}

func TestRules(t *testing.T) {
	for name, caps := range map[string][]imap.Cap{"modern": modern, "old server": {imap.CapIdle, imap.CapUIDPlus}} {
		t.Run(name, func(t *testing.T) {
			p := startProvider(t, caps...)
			p.deliver(t, "INBOX", plainMail("shop@example.com", "Old sale", "x"))
			s := open(t, t.TempDir())
			_, _, ch, stop := s.hub.Subscribe(0)
			defer stop()
			m := p.add(t, s)
			eventually(t, "the old mail", func() bool { l := s.mustList(t, Query{}); return len(l) == 1 && l[0].Snippet != "" })
			yes := true
			try := func(r Rule) int {
				t.Helper()
				got, err := s.TryRule(t.Context(), r)
				if err != nil {
					t.Fatal(err)
				}
				return got.Hits
			}
			sale := Rule{Name: "Sales", When: When{Subject: []string{"SALE", "offer"}}, Then: Then{Move: RoleArchive, Read: true}}
			if try(sale) != 1 || try(Rule{When: When{Subject: sale.When.Subject, From: []string{"nobody"}}, Then: sale.Then}) != 0 || try(Rule{When: When{Text: []string{"X"}}, Then: sale.Then}) != 1 {
				t.Error("the dry run")
			}
			if l := s.mustList(t, Query{}); len(l) != 1 {
				t.Error("the dry run did something")
			}
			for _, bad := range []Rule{{Then: Then{Read: true}}, {When: sale.When}, {When: sale.When, Then: Then{Move: "delete"}}, {When: sale.When, Then: Then{FolderID: "x"}}, {When: When{From: []string{" "}}, Then: sale.Then}} {
				if _, err := s.SaveRule(t.Context(), bad); err == nil {
					t.Errorf("%+v was accepted", bad)
				}
			}
			first := s.mustRule(t, sale)
			second := s.mustRule(t, Rule{Name: "Word", When: When{Text: []string{"pineapple"}}, Then: Then{Star: true, Notify: NotifyAlways}})
			s.mustRule(t, Rule{Name: "Lists", When: When{List: &yes}, Then: Then{Notify: NotifyNever}})
			s.mustRule(t, Rule{Name: "Boss", When: When{From: []string{"boss"}}, Then: Then{Star: true}, Stop: true})
			s.mustRule(t, Rule{Name: "After boss", When: When{From: []string{"boss"}}, Then: Then{Move: RoleTrash}})

			quiet := false
			if _, err := s.Update(t.Context(), m.ID, Patch{Notify: &quiet}); err != nil {
				t.Fatal(err)
			}
			p.deliver(t, "INBOX", plainMail("shop@example.com", "New sale", "nothing"))
			p.deliver(t, "INBOX", plainMail("shop@example.com", "Best offer", "with pineapple"))
			p.deliver(t, "INBOX", "List-Id: <a.example>\n"+plainMail("list@example.com", "Digest", "x"))
			p.deliver(t, "INBOX", plainMail("Big Boss <b@example.com>", "Work", "x"))
			eventually(t, "the rules to finish", func() bool { l, _ := s.RuleLog(t.Context()); return len(l) == 5 && len(s.mustList(t, Query{})) == 3 })
			told := map[string]bool{}
			for wait := time.After(300 * time.Millisecond); wait != nil; {
				select {
				case e := <-ch:
					if data, ok := e.Data.(map[string]any); ok && e.Type == "mail.new" {
						for _, m := range data["messages"].([]Message) {
							told[m.Subject] = data["notify"].(bool)
							if m.Subject == "Best offer" {
								if _, err := s.db.message(t.Context(), m.ID); err != nil {
									t.Errorf("the notification opens nothing: %v", err)
								}
							}
						}
					}
				case <-wait:
					wait = nil
				}
			}
			if fmt.Sprint(told) != "map[Best offer:true Work:false]" {
				t.Errorf("told: %v", told)
			}
			for folder, want := range map[string]string{
				"INBOX": "Work unread=true star=true; Digest unread=true star=false; Old sale unread=true star=false", "Archive": "Best offer unread=false star=true; New sale unread=false star=false",
			} {
				if got := p.subjects(t, folder); !sameParts(got, want) {
					t.Errorf("%s: %s", folder, got)
				}
			}

			// Taking it back, and then the rules leave it alone.
			if n, err := s.UndoRules(t.Context(), nil, first.ID); err != nil || n != 2 {
				t.Fatalf("undone: %d %v", n, err)
			}
			if n, err := s.UndoRules(t.Context(), nil, second.ID); err != nil || n != 1 {
				t.Fatalf("undone: %d %v", n, err)
			}
			eventually(t, "all of it back", func() bool { return len(s.mustList(t, Query{})) == 5 })
			time.Sleep(settle + 200*time.Millisecond)
			if got := p.subjects(t, "INBOX"); !sameParts(got, "Work unread=true star=true; Digest unread=true star=false; Old sale unread=true star=false; New sale unread=true star=false; Best offer unread=true star=false") {
				t.Errorf("after undo: %s", got)
			}
			log, _ := s.RuleLog(t.Context())
			undone := 0
			for _, l := range log {
				if l.Undone {
					undone++
				}
			}
			if len(log) != 5 || undone != 3 {
				t.Errorf("log: %+v", log)
			}

			ids := []string{second.ID, first.ID}
			if err := s.OrderRules(t.Context(), ids); err != nil {
				t.Fatal(err)
			}
			if l, _ := s.Rules(t.Context()); l[0].ID != second.ID || l[1].ID != first.ID || len(l) != 5 {
				t.Errorf("order: %+v", l)
			}
		})
	}
}

func sameParts(a, b string) bool {
	x, y := map[string]bool{}, map[string]bool{}
	for s := range strings.SplitSeq(a, "; ") {
		x[s] = true
	}
	for s := range strings.SplitSeq(b, "; ") {
		y[s] = true
	}
	return fmt.Sprint(x) == fmt.Sprint(y)
}

func TestTheRuleLogStaysSmall(t *testing.T) {
	p := startProvider(t, modern...)
	s := open(t, t.TempDir())
	m := p.add(t, s)
	r := Rule{ID: "r", Name: "R"}
	for i := range maxRuleLog + 20 {
		if err := s.logRules(t.Context(), Message{MailboxID: m.ID, messageID: fmt.Sprint(i)}, []hit{{r, Did{Star: true}}}, ""); err != nil {
			t.Fatal(err)
		}
	}
	var n int
	if _ = s.db.r.QueryRow(`SELECT COUNT(*) FROM rule_log`).Scan(&n); n != maxRuleLog {
		t.Errorf("%d lines", n)
	}
}
