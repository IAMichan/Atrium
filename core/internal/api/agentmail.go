package api

import (
	"context"
	"errors"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/IAMichan/atrium/core/internal/agent"
	"github.com/IAMichan/atrium/core/internal/mail"
)

// What an agent may do with mail. Every route says which level it needs; the level is what the
// person chose in the settings, not something the agent can send along.

const (
	sendWindow = time.Hour
	sendMax    = 30 // mails an agent can send in that time without a question
	// webPrefix marks the id of a message in a web mailbox: "web:<mailbox>:<key>".
	webPrefix = "web:"
)

// sendLimit stops an agent that keeps on sending.
type sendLimit struct {
	mu   sync.Mutex
	sent []time.Time
}

func (l *sendLimit) take(now time.Time) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	kept := l.sent[:0]
	for _, t := range l.sent {
		if now.Sub(t) < sendWindow {
			kept = append(kept, t)
		}
	}
	l.sent = kept
	if len(l.sent) >= sendMax {
		return false
	}
	l.sent = append(l.sent, now)
	return true
}

func (s *Server) agentMailRoutes(route func(string, handlerFunc)) {
	if s.Mail == nil || s.Agent == nil {
		return
	}
	needs := func(levels string, fn handlerFunc) handlerFunc {
		return func(w http.ResponseWriter, r *http.Request) (any, error) {
			if level := s.Agent.MailLevel(); !strings.Contains(levels, level) {
				return nil, &apiError{http.StatusForbidden, "not_allowed", "The user does not allow this. They can change it in Atrium: Settings, Accounts, AI agents, Mail"}
			}
			return fn(w, r)
		}
	}
	const reading, changing = "read ask full", "ask full"
	// Managing mailboxes goes with access itself, like managing accounts.
	route("GET /v1/agent/mail/mailboxes", func(_ http.ResponseWriter, r *http.Request) (any, error) {
		list, err := s.Mail.Mailboxes(r.Context())
		return map[string]any{"mailboxes": list, "allowed": s.Agent.MailLevel()}, err
	})
	route("PATCH /v1/agent/mail/mailboxes/{id}", func(w http.ResponseWriter, r *http.Request) (any, error) {
		var in mail.Patch
		if err := decode(w, r, &in); err != nil {
			return nil, err
		}
		in.Password = nil // only the person types passwords, in the app
		return s.Mail.Update(r.Context(), r.PathValue("id"), in)
	})
	route("POST /v1/agent/mail/mailboxes/{id}/reconnect", func(_ http.ResponseWriter, r *http.Request) (any, error) {
		return s.Mail.Reconnect(r.Context(), r.PathValue("id"))
	})
	route("POST /v1/agent/mail/requests", s.agentMailAsk)

	route("GET /v1/agent/mail/mailboxes/{id}/folders", needs(reading, func(_ http.ResponseWriter, r *http.Request) (any, error) {
		return s.Mail.Folders(r.Context(), r.PathValue("id"))
	}))
	route("GET /v1/agent/mail/messages", needs(reading, s.agentListMail))
	route("GET /v1/agent/mail/messages/{id}", needs(reading, s.agentReadMail))
	route("POST /v1/agent/mail/change", needs(changing, s.agentChangeMail))
	route("POST /v1/agent/mail/drafts", needs(changing, s.agentDraft))
	route("POST /v1/agent/mail/send", needs(changing, s.agentSend))
	s.agentMailExtra(route, needs)
}

func (s *Server) agentListMail(_ http.ResponseWriter, r *http.Request) (any, error) {
	q := mailQuery(r)
	if q.Limit <= 0 || q.Limit > 100 {
		q.Limit = 25
	}
	list, err := s.Mail.Mailboxes(r.Context())
	if err != nil {
		return nil, err
	}
	var skipped []map[string]string
	for _, m := range list {
		if m.Kind != mail.KindWeb {
			continue
		}
		if m.ID == q.MailboxID {
			j := mail.Job{MailboxID: m.ID, Action: mail.JobList, Limit: q.Limit, Text: q.Text}
			if q.Text != "" {
				j.Action = mail.JobSearch
			}
			out, err := s.webJob(r.Context(), j)
			if err != nil {
				return nil, err
			}
			return withWebIDs(out, m.ID, q.Unread), nil
		}
		skipped = append(skipped, map[string]string{"mailbox_id": m.ID, "name": m.Name})
	}
	if q.MailboxID != "" {
		if _, err = s.Mail.Mailbox(r.Context(), q.MailboxID); err != nil {
			return nil, err
		}
	}
	if q.Text == "" && (q.Role != "" || q.FolderID != "") {
		// Other folders than the inbox are not kept up to date all the time.
		if err = s.Mail.Refresh(r.Context(), q); err != nil && !errors.Is(err, mail.ErrOffline) {
			return nil, err
		}
	}
	if q.Text != "" && r.URL.Query().Get("server") == "1" {
		if err = s.Mail.SearchServer(r.Context(), q); err != nil {
			return nil, err
		}
	}
	page, err := s.Mail.List(r.Context(), q)
	if err != nil {
		return nil, err
	}
	out := map[string]any{"messages": page.Messages, "more": page.More}
	if q.MailboxID == "" && len(skipped) > 0 {
		out["not_included"] = skipped // web mailboxes are asked one at a time
	}
	return out, nil
}

// withWebIDs turns the keys of the page into ids that say which mailbox they are from.
func withWebIDs(out map[string]any, mailboxID string, unreadOnly bool) map[string]any {
	list, _ := out["messages"].([]any)
	kept := []any{}
	for _, raw := range list {
		m, ok := raw.(map[string]any)
		if !ok {
			continue
		}
		if unread, _ := m["unread"].(bool); unreadOnly && !unread {
			continue
		}
		key, _ := m["key"].(string)
		delete(m, "key")
		m["id"], m["mailbox_id"] = webPrefix+mailboxID+":"+key, mailboxID
		kept = append(kept, m)
	}
	out["messages"] = kept
	return out
}

func splitWebID(id string) (mailboxID, key string, ok bool) {
	rest, ok := strings.CutPrefix(id, webPrefix)
	if !ok {
		return "", "", false
	}
	return strings.Cut(rest, ":")
}

func (s *Server) agentReadMail(_ http.ResponseWriter, r *http.Request) (any, error) {
	id := r.PathValue("id")
	if box, key, ok := splitWebID(id); ok {
		return s.webJob(r.Context(), mail.Job{MailboxID: box, Action: mail.JobRead, Key: key})
	}
	m, err := s.Mail.Get(r.Context(), id)
	if err != nil {
		return nil, err
	}
	const most = 100_000
	if len(m.Text) > most {
		m.Text = strings.ToValidUTF8(m.Text[:most], "") + "\n[…]"
	}
	return m, nil
}

func (s *Server) agentChangeMail(w http.ResponseWriter, r *http.Request) (any, error) {
	var in struct {
		IDs      []string `json:"ids"`
		Change   string   `json:"change"`
		FolderID string   `json:"folder_id"`
	}
	if err := decode(w, r, &in); err != nil {
		return nil, err
	}
	var own []string
	done := 0
	for _, id := range in.IDs {
		box, key, ok := splitWebID(id)
		if !ok {
			own = append(own, id)
			continue
		}
		action := map[string]string{"archive": mail.JobArchive, "trash": mail.JobTrash, "read": mail.JobSeen, "unread": mail.JobUnread}[in.Change]
		if action == "" {
			return nil, badRequest("In a web mailbox you can only archive, trash, or mark as read or unread")
		}
		if _, err := s.webJob(r.Context(), mail.Job{MailboxID: box, Action: action, Key: key}); err != nil {
			return nil, err
		}
		done++
	}
	if len(own) > 0 || done == 0 {
		yes, no := true, false
		var err error
		switch in.Change {
		case "read":
			err = s.Mail.Mark(r.Context(), own, &no, nil)
		case "unread":
			err = s.Mail.Mark(r.Context(), own, &yes, nil)
		case "star":
			err = s.Mail.Mark(r.Context(), own, nil, &yes)
		case "unstar":
			err = s.Mail.Mark(r.Context(), own, nil, &no)
		case "archive", "trash", "junk", "inbox":
			err = s.Mail.Move(r.Context(), own, in.Change, "")
		case "move":
			if in.FolderID == "" {
				return nil, badRequest("Give the folder_id to move to")
			}
			err = s.Mail.Move(r.Context(), own, "", in.FolderID)
		default:
			err = badRequest("The change is read, unread, star, unstar, archive, trash, junk, inbox or move")
		}
		if err != nil {
			return nil, err
		}
	}
	return map[string]any{"ok": true}, nil
}

func (s *Server) agentDraft(w http.ResponseWriter, r *http.Request) (any, error) {
	out, box, err := s.agentMail(w, r, true)
	if err != nil {
		return nil, err
	}
	if box.Kind == mail.KindWeb {
		_, err = s.webJob(r.Context(), mail.Job{MailboxID: box.ID, Action: mail.JobDraft, Mail: &out})
	} else {
		err = s.Mail.SaveDraft(r.Context(), out)
	}
	return map[string]any{"status": "draft saved"}, err
}

// agentMail reads and checks a mail of an agent. Files are left out: an agent could be talked into
// sending any file on the computer.
func (s *Server) agentMail(w http.ResponseWriter, r *http.Request, draft bool) (mail.Outgoing, mail.Mailbox, error) {
	var out mail.Outgoing
	if err := decode(w, r, &out); err != nil {
		return out, mail.Mailbox{}, err
	}
	return s.checkAgentMail(r.Context(), out, draft)
}

func (s *Server) checkAgentMail(ctx context.Context, out mail.Outgoing, draft bool) (mail.Outgoing, mail.Mailbox, error) {
	if len(out.Files) > 0 {
		return out, mail.Mailbox{}, badRequest("An agent cannot attach files. Make a draft and ask the user to add them")
	}
	if out.Forward != "" {
		return out, mail.Mailbox{}, badRequest("An agent cannot forward the files of a mail. Make a draft with the text, or ask the user to forward it")
	}
	if box, _, ok := splitWebID(out.ReplyTo); ok {
		return out, mail.Mailbox{}, badRequest("A reply in the web mailbox " + box + " is not possible from here. Send a new mail to the sender, or ask the user to answer it")
	}
	out, err := s.Mail.Validate(ctx, out, draft)
	if err != nil {
		return out, mail.Mailbox{}, err
	}
	box, err := s.Mail.Mailbox(ctx, out.MailboxID)
	return out, box, err
}

func (s *Server) agentSend(w http.ResponseWriter, r *http.Request) (any, error) {
	out, box, err := s.agentMail(w, r, false)
	if err != nil {
		return nil, err
	}
	if s.Agent.MailLevel() == agent.MailFull {
		if !s.mailSent.take(time.Now()) {
			return nil, tooMuchMail()
		}
		if err = s.sendMail(r.Context(), out, box); err != nil {
			return nil, err
		}
		return map[string]any{"status": "sent"}, nil
	}
	ask, err := s.agentRequests.Add(agent.Request{Action: agent.ActionMailSend, MailboxID: box.ID, Mail: &out})
	if errors.Is(err, agent.ErrTooMany) {
		return nil, badRequest(sentence(err.Error()))
	}
	return ask, err
}

func (s *Server) sendMail(ctx context.Context, out mail.Outgoing, box mail.Mailbox) error {
	if box.Kind == mail.KindWeb {
		_, err := s.webJob(ctx, mail.Job{MailboxID: box.ID, Action: mail.JobSend, Mail: &out})
		return err
	}
	return s.Mail.Send(ctx, out)
}

func (s *Server) agentMailAsk(w http.ResponseWriter, r *http.Request) (any, error) {
	var in agent.Request
	if err := decode(w, r, &in); err != nil {
		return nil, err
	}
	ask := agent.Request{Action: in.Action}
	switch in.Action {
	case agent.ActionMailAdd:
		if len(in.Mailboxes) == 0 || len(in.Mailboxes) > 20 {
			return nil, badRequest("Give 1 to 20 mailboxes")
		}
		for _, n := range in.Mailboxes {
			if n.Password != "" {
				return nil, badRequest("Never pass a password. The user types it in Atrium")
			}
			if !mail.IsWeb(n.Provider) && len(in.Mailboxes) > 1 {
				return nil, badRequest("Gmail and IMAP mailboxes need a password from the user, so add those one at a time")
			}
			if n.Provider == mail.ProviderOWA {
				return nil, badRequest("The user has to add the web mail of an own server in Atrium, because of its address")
			}
			if err := mail.CheckNew(n); err != nil {
				return nil, err
			}
			ask.Mailboxes = append(ask.Mailboxes, mail.New{Provider: n.Provider, Name: n.Name, Email: n.Email, Username: n.Username, IMAP: n.IMAP, SMTP: n.SMTP, SessionOf: n.SessionOf})
		}
	case agent.ActionMailRemove:
		box, err := s.Mail.Mailbox(r.Context(), in.MailboxID)
		if err != nil {
			return nil, err
		}
		ask.MailboxID = box.ID
	default:
		return nil, badRequest("The action is mail_add or mail_remove")
	}
	out, err := s.agentRequests.Add(ask)
	if errors.Is(err, agent.ErrTooMany) {
		return nil, badRequest(sentence(err.Error()))
	}
	return out, err
}

// acceptAgentMail does what the person just agreed to: exactly what the core stored when it was
// asked, so nothing can change between the question and the answer.
func (s *Server) acceptAgentMail(ctx context.Context, id string) (any, error) {
	ask, err := s.agentRequests.Get(id)
	if err != nil {
		return agentResult(ask, err)
	}
	if ask.Action == agent.ActionMailAdd && !mail.IsWeb(ask.Mailboxes[0].Provider) {
		// The app shows the form for the password and reports when it is done.
		return agentResult(s.agentRequests.Set(id, agent.StatusAccepted, ""))
	}
	if ask, err = s.agentRequests.Take(id); err != nil {
		return agentResult(ask, err)
	}
	ctx = context.WithoutCancel(ctx)
	switch ask.Action {
	case agent.ActionMailSend:
		var box mail.Mailbox
		if box, err = s.Mail.Mailbox(ctx, ask.MailboxID); err == nil {
			err = s.sendAgreed(ctx, ask, box)
		}
	case agent.ActionMailRemove:
		err = s.Mail.Remove(ctx, ask.MailboxID)
	case agent.ActionMailAdd:
		for _, n := range ask.Mailboxes {
			if _, addErr := s.Mail.Add(ctx, n); addErr != nil && !errors.Is(addErr, mail.ErrDuplicate) {
				err = errors.Join(err, addErr)
			}
		}
	default:
		err = s.acceptMailExtra(ctx, ask)
	}
	if err != nil {
		return agentResult(s.agentRequests.Fail(id, sentence(firstLine(err))))
	}
	return agentResult(s.agentRequests.Set(id, agent.StatusDone, ""))
}
