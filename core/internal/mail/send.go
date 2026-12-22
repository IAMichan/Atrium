package mail

import (
	"bytes"
	"context"
	"errors"
	"strings"
	"time"

	"github.com/emersion/go-imap/v2"
	"github.com/emersion/go-imap/v2/imapclient"
	"github.com/emersion/go-smtp"
)

var imapNoUpdates imapclient.Options

const maxRecipients = 100

// composed is a mail that is ready to go.
type composed struct {
	box  Mailbox
	raw  []byte
	to   []string
	mail Outgoing
	orig *Message
}

// Validate checks a mail and gives it with clean addresses, without sending anything.
func (s *Service) Validate(ctx context.Context, out Outgoing, draft bool) (Outgoing, error) {
	if out.MailboxID == "" && out.ReplyTo != "" {
		if m, err := s.db.message(ctx, out.ReplyTo); err == nil {
			out.MailboxID = m.MailboxID
		}
	}
	m, err := s.db.mailbox(ctx, out.MailboxID)
	if errors.Is(err, ErrNotFound) {
		return out, invalid("Choose the mailbox to send from")
	}
	if err != nil {
		return out, err
	}
	total := 0
	for _, list := range []*[]Address{&out.To, &out.Cc, &out.Bcc} {
		clean := make([]Address, 0, len(*list))
		for _, a := range *list {
			email, err := cleanAddress(a.Email)
			if err != nil {
				return out, err
			}
			clean = append(clean, Address{oneLine(a.Name), email})
		}
		*list = clean
		total += len(clean)
	}
	if total == 0 && !draft {
		return out, invalid("Fill in who gets this mail")
	}
	if total > maxRecipients {
		return out, invalid("Send to at most %d people at once", maxRecipients)
	}
	out.Subject = clip(oneLine(out.Subject), 500)
	size := len(out.Text)
	for _, f := range out.Files {
		size += len(f.Data)
	}
	if size > maxSend || len(out.Files) > 50 {
		return out, &Invalid{sentence(errTooLarge)}
	}
	if m.Kind == KindWeb && len(out.Files) > 0 {
		return out, invalid("Add files in the web mail itself: %s runs in its own page", m.Name)
	}
	return out, nil
}

func (s *Service) compose(ctx context.Context, out Outgoing, draft bool) (*composed, error) {
	out, err := s.Validate(ctx, out, draft)
	if err != nil {
		return nil, err
	}
	c := &composed{mail: out}
	if c.box, err = s.db.mailbox(ctx, out.MailboxID); err != nil {
		return nil, err
	}
	if c.box.Kind == KindWeb {
		return nil, ErrWeb
	}
	var inReplyTo string
	var refs []string
	if out.ReplyTo != "" {
		if c.orig, err = s.Get(ctx, out.ReplyTo); err != nil {
			return nil, err
		}
		inReplyTo, refs = c.orig.messageID, c.orig.references
		if len(refs) > 30 {
			refs = append(refs[:1:1], refs[len(refs)-29:]...)
		}
	}
	files := out.Files
	if out.Forward != "" {
		m, err := s.Get(ctx, out.Forward)
		if err != nil {
			return nil, err
		}
		size := 0
		for _, f := range files {
			size += len(f.Data)
		}
		for _, a := range m.Attachments {
			if a.Inline {
				continue
			}
			_, raw, err := s.File(ctx, m.ID, a.Part)
			if err != nil {
				return nil, err
			}
			if size += len(raw); size > maxSend {
				return nil, &Invalid{sentence(errTooLarge)}
			}
			files = append(files[:len(files):len(files)], OutputFile{Name: a.Name, Type: a.Type, Data: raw})
		}
	}
	from := Address{Email: c.box.Email}
	if c.box.Name != c.box.Email {
		from.Name = c.box.Name
	}
	if c.raw, err = build(from, out, inReplyTo, refs, files, draft); err != nil {
		return nil, err
	}
	for _, list := range [][]Address{out.To, out.Cc, out.Bcc} {
		for _, a := range list {
			c.to = append(c.to, a.Email)
		}
	}
	return c, nil
}

// Send sends a mail and keeps a copy in the folder for sent mail.
func (s *Service) Send(ctx context.Context, out Outgoing) error {
	c, err := s.compose(ctx, out, false)
	if err != nil {
		return err
	}
	if s.demo {
		return s.demoSend(ctx, c)
	}
	password, err := s.secrets.get(c.box.ID, c.box.SecretIn)
	if err != nil {
		return ErrPassword
	}
	sc, err := dialSMTP(ctx, &c.box, password)
	if err != nil {
		if errors.Is(err, ErrPassword) {
			return err
		}
		return errors.New(sentence(err))
	}
	defer func() { _ = sc.Close() }()
	if err = guarded(ctx, 5*time.Minute, sc.Close, func() error { return sc.SendMail(c.box.Email, c.to, bytes.NewReader(c.raw)) }); err != nil {
		var refused *smtp.SMTPError
		if errors.As(err, &refused) {
			return invalid("The mail server refused this mail: %s", clip(oneLine(refused.Message), 200))
		}
		// After this point nobody knows whether it went out, so never say it did not.
		return errors.New("the connection was lost while sending; look in your sent mail before you try again")
	}
	_ = sc.Quit()

	// It is sent. What follows is housekeeping, and must not make it look as if it failed.
	go s.afterSend(context.WithoutCancel(ctx), c)
	return nil
}

func (s *Service) afterSend(ctx context.Context, c *composed) {
	w := s.worker(c.box.ID)
	if w == nil {
		return
	}
	err := w.do(ctx, func() error {
		f, err := s.db.folderByRole(ctx, c.box.ID, RoleSent)
		if err != nil {
			return err
		}
		// Gmail puts it there by itself.
		if c.box.Provider != ProviderGmail {
			if err = w.append(f, c.raw, imap.FlagSeen); err != nil {
				return err
			}
		}
		if c.orig != nil {
			from, err := s.db.folder(ctx, c.orig.FolderID)
			if err != nil {
				return err
			}
			if err = w.setFlags(ctx, from, []Message{*c.orig}, imap.FlagAnswered, true); err != nil {
				return err
			}
			if _, err = s.db.w.ExecContext(ctx, `UPDATE messages SET answered = 1 WHERE id = ?`, c.orig.ID); err != nil {
				return err
			}
			s.publishChanged(from.MailboxID, from.ID)
		}
		return w.syncFolder(ctx, f, true)
	})
	if err != nil {
		s.log.Warn().Err(err).Msg("The copy of a sent mail could not be kept")
	}
}

// SaveDraft puts a mail with the drafts, also on the server, so every program shows it.
func (s *Service) SaveDraft(ctx context.Context, out Outgoing) error {
	if strings.TrimSpace(out.Subject+out.Text) == "" && len(out.To)+len(out.Files) == 0 {
		return invalid("There is nothing to keep yet")
	}
	c, err := s.compose(ctx, out, true)
	if err != nil {
		return err
	}
	if s.demo {
		return nil
	}
	w := s.worker(c.box.ID)
	if w == nil {
		return ErrOffline
	}
	return w.do(ctx, func() error {
		f, err := s.db.folderByRole(ctx, c.box.ID, RoleDrafts)
		if errors.Is(err, ErrNotFound) {
			f, err = w.create(ctx, "Drafts", RoleDrafts)
		}
		if err != nil {
			return err
		}
		if err = w.append(f, c.raw, imap.FlagDraft, imap.FlagSeen); err != nil {
			return err
		}
		return w.syncFolder(ctx, f, true)
	})
}
