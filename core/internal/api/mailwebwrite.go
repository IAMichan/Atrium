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
	forward := out.ReplyTo == "" && out.Forward != ""
	about := out.ReplyTo
	if forward {
		about = out.Forward
	}
	boxID, key, answer := mail.SplitWebID(about)
	if !answer {
		boxID = out.MailboxID
	}
	if !s.isWebBox(ctx, boxID) {
		return false, nil
	}
	if out.MailboxID != "" && out.MailboxID != boxID || about != "" && !answer {
		return true, badRequest("In a web mailbox you can only answer and forward the mail of that mailbox")
	}
	if out.ReplyTo != "" && out.Forward != "" {
		return true, badRequest("Answer a mail or forward it, not both")
	}
	if answer {
		if err := s.onlyOutlook(ctx, []string{about}); err != nil {
			return true, err
		}
		if !forward && strings.TrimSpace(out.Text) == "" {
			return true, badRequest("Write something first")
		}
	}
	out.MailboxID, out.ReplyTo, out.Forward = boxID, "", ""
	out, err := s.Mail.Validate(ctx, out, action == mail.JobDraft)
	if err != nil {
		return true, err
	}
	j := mail.Job{MailboxID: boxID, Action: action, Mail: &out}
	if box, err := s.Mail.Mailbox(ctx, boxID); err != nil {
		return true, err
	} else if box.Provider != mail.ProviderGmailWeb && out.HTML != "" {
		if j.Body, j.BodyPictures, err = mail.BodyNodes(out.HTML); err != nil {
			return true, err
		}
	}
	out.HTML = ""
	if forward {
		m, err := s.Mail.Get(ctx, about)
		if err != nil {
			return true, err
		}
		for _, a := range m.Attachments {
			if !a.Inline {
				j.With = append(j.With, a.Name)
			}
		}
	}
	if answer {
		out.Subject = ""
		if action == mail.JobDraft && !forward {
			out.To, out.Cc, out.Bcc = nil, nil, nil
		}
		j.Key, j.Near, j.ReplyAll, j.Forward = key, s.near(ctx, boxID, key), all && !forward, forward
	}
	if _, err = s.signedJob(ctx, j); err == nil && answer {
		s.Mail.ForgetTalk(boxID, key)
	}
	return true, err
}
