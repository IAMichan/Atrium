package api

import (
	"context"
	"strings"

	"github.com/IAMichan/atrium/core/internal/mail"
)

func (s *Server) isWebBox(ctx context.Context, id string) bool {
	if id == "" {
		return false
	}
	box, err := s.Mail.Mailbox(ctx, id)
	return err == nil && box.Kind == mail.KindWeb
}

// writeWeb sends a mail that somebody wrote in Atrium from the page of a web mailbox, or leaves it with
// the drafts there. False when the mail is of another kind of mailbox. The page takes plain text, and
// puts its own signature under it. For an answer the page fills in the people and the subject; it
// only goes out when those are the people of out.
func (s *Server) writeWeb(ctx context.Context, out mail.Outgoing, all bool, action string) (bool, error) {
	boxID, key, answer := mail.SplitWebID(out.ReplyTo)
	if !answer {
		boxID = out.MailboxID
	}
	if !s.isWebBox(ctx, boxID) {
		return false, nil
	}
	if out.MailboxID != "" && out.MailboxID != boxID || out.ReplyTo != "" && !answer {
		return true, badRequest("An answer goes out from the mailbox that the message is in")
	}
	if out.Forward != "" {
		return true, badRequest("The files of a mail can only be forwarded in the page of its mailbox")
	}
	if answer {
		if err := s.onlyOutlook(ctx, []string{out.ReplyTo}); err != nil {
			return true, err
		}
		if strings.TrimSpace(out.Text) == "" {
			return true, badRequest("Write something first")
		}
	}
	out.MailboxID, out.ReplyTo = boxID, ""
	out, err := s.Mail.Validate(ctx, out, action == mail.JobDraft)
	if err != nil {
		return true, err
	}
	out.HTML = ""
	j := mail.Job{MailboxID: boxID, Action: action, Mail: &out}
	if answer {
		out.Subject = ""
		if action == mail.JobDraft {
			out.To, out.Cc, out.Bcc = nil, nil, nil
		}
		j.Key, j.Near, j.ReplyAll = key, s.near(ctx, boxID, key), all
	}
	if _, err = s.signedJob(ctx, j); err == nil && answer {
		s.Mail.ForgetTalk(boxID, key)
	}
	return true, err
}
