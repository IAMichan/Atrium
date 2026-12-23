package api

import (
	"context"
	"encoding/json"
	"errors"
	"sync"
	"time"

	"github.com/IAMichan/atrium/core/internal/mail"
)

// Mail in web mailboxes, for the routes that treat it like other mail. Everything is done in the page
// of the mailbox, one thing at a time, because the app has one hidden page for all of them.

const (
	maxWebChanges = 25 // each takes seconds
	webSearchTime = 4 * time.Minute
	webFound      = 50
)

var errInPage = badRequest("In a web mailbox that only works in its own page. From here you can archive, trash, or mark as read or unread")

func splitWeb(ids []string) (web, own []string) {
	for _, id := range ids {
		if _, _, ok := mail.SplitWebID(id); ok {
			web = append(web, id)
		} else {
			own = append(own, id)
		}
	}
	return web, own
}

// changeWeb does the same to several messages, and stops at the first that does not work.
func (s *Server) changeWeb(ctx context.Context, ids []string, action string) error {
	if len(ids) > maxWebChanges {
		return badRequest("Choose at most 25 messages of web mailboxes at a time")
	}
	for _, id := range ids {
		box, key, _ := mail.SplitWebID(id)
		if _, err := s.webJob(ctx, mail.Job{MailboxID: box, Action: action, Key: key}); err != nil {
			return err
		}
		if err := s.Mail.WebDone(context.WithoutCancel(ctx), box, key, action); err != nil {
			return err
		}
	}
	return nil
}

// searchEverywhere lets the servers of IMAP mailboxes and the pages of web mailboxes search. What is
// found can be seen as it comes in. It only fails when nothing could search.
func (s *Server) searchEverywhere(ctx context.Context, q mail.Query) error {
	boxes, err := s.Mail.Mailboxes(ctx)
	if err != nil {
		return err
	}
	var web []mail.Mailbox
	own := false
	for _, b := range boxes {
		switch {
		case q.MailboxID != "" && b.ID != q.MailboxID:
		case b.Kind != mail.KindWeb:
			own = true
		case q.FolderID == "" && q.Role == "":
			web = append(web, b)
		}
	}
	if len(web) == 0 {
		return s.Mail.SearchServer(ctx, q)
	}
	var wg sync.WaitGroup
	var ownErr error
	if own {
		wg.Go(func() { ownErr = s.Mail.SearchServer(ctx, q) })
	}
	ctx, cancel := context.WithTimeout(ctx, webSearchTime)
	defer cancel()
	var problems []error
	for _, b := range web {
		if err := s.searchWeb(ctx, b.ID, q.Text); err != nil {
			problems = append(problems, err)
		}
	}
	wg.Wait()
	if len(problems) == len(web) && (!own || ownErr != nil) {
		return errors.Join(append(problems, ownErr)...)
	}
	return nil
}

func (s *Server) searchWeb(ctx context.Context, mailboxID, text string) error {
	raw, err := s.Mail.Jobs().Run(ctx, mail.Job{MailboxID: mailboxID, Action: mail.JobSearch, Text: text, Limit: webFound})
	if err != nil {
		return err
	}
	var found struct {
		Messages []mail.WebRow `json:"messages"`
	}
	if err = json.Unmarshal(raw, &found); err != nil {
		return err
	}
	return s.Mail.PutWeb(ctx, mailboxID, mail.WebPage{Tab: "found", Messages: found.Messages, Found: text})
}
