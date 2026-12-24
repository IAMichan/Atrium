package push

import (
	"cmp"
	"context"
	"fmt"
	"slices"
	"strings"
	"time"
)

// Letter is a mail that came in.
type Letter struct {
	ID, From, Subject string
	Unread            bool
}

type letters struct {
	name string
	list []Letter
}

// Mail hears of mail that came in and gives a notification. box is the name of the mailbox, or empty when
// there is only one.
func (s *Service) Mail(boxID, box string, list []Letter) {
	if len(list) == 0 {
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if w := s.letters[boxID]; w != nil {
		w.list = append(w.list, list...)
		return
	}
	s.letters[boxID] = &letters{box, slices.Clone(list)}
	time.AfterFunc(settle, func() { s.tellMail(boxID) })
}

func (s *Service) tellMail(boxID string) {
	s.mu.Lock()
	w := s.letters[boxID]
	delete(s.letters, boxID)
	s.mu.Unlock()
	if w == nil || s.ctx.Err() != nil || !s.On() || s.MailOn != nil && !s.MailOn() {
		return
	}
	ctx, cancel := context.WithTimeout(s.ctx, time.Minute)
	defer cancel()
	devices, err := s.devices(ctx)
	devices = slices.DeleteFunc(devices, func(d Device) bool { return !d.Mail })
	if err != nil || len(devices) == 0 {
		return
	}
	if s.Unread != nil { // read on another screen already
		w.list = slices.DeleteFunc(w.list, func(l Letter) bool { return l.Unread && !s.Unread(ctx, l.ID) })
	}
	if len(w.list) == 0 {
		return
	}
	topic := "mailbox:" + boxID
	if len(w.list) == 1 {
		topic = "mail:" + w.list[0].ID
	}
	s.toAll(ctx, devices, topic, func(d Device) *note {
		n := w.note(d.Preview, wordsIn(d.Lang))
		n.Mail = topic
		return &n
	})
}

func (w *letters) note(preview bool, t words) note {
	in := ""
	if w.name != "" {
		in = " · " + clip(w.name, 60)
	}
	if len(w.list) == 1 {
		l := w.list[0]
		n := note{Title: clip(cmp.Or(l.From, t.mail), 100) + in, Body: t.mail}
		if preview {
			n.Body = clip(cmp.Or(l.Subject, t.mail), 300)
		}
		return n
	}
	n := note{Title: fmt.Sprintf(t.mails, len(w.list)) + in, Body: t.mail}
	if preview {
		var from []string
		for _, l := range w.list {
			if l.From != "" && !slices.Contains(from, l.From) && len(from) < 4 {
				from = append(from, l.From)
			}
		}
		n.Body = clip(cmp.Or(strings.Join(from, ", "), t.mail), 300)
	}
	return n
}
