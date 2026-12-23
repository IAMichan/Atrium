package mail

import (
	"context"
	"errors"
	"time"

	"github.com/emersion/go-imap/v2"
)

// The copy of a sent mail in the folder for sent mail. The mail is out already, so this can wait for
// a connection, but it may not get lost: it stays on the disk until the server has it.

const (
	copyLimit = 10 * time.Minute // to upload one, also over a slow line
	keepCopy  = 60 * 24 * time.Hour
)

// keepSent stores the copy. Gmail and Microsoft make one by themselves.
func (s *Service) keepSent(ctx context.Context, c *composed) {
	if ownCopy(c.box.Provider) {
		return
	}
	if _, err := s.db.w.ExecContext(ctx, `INSERT INTO sent_copies (id, mailbox_id, message_id, raw, at) VALUES (?, ?, ?, ?, ?)`, newID("c"), c.box.ID, c.messageID, c.raw, time.Now().UnixMilli()); err != nil {
		s.log.Warn().Err(err).Msg("The copy of a sent mail could not be kept")
	}
}

// copyDue uploads what still waits, for the mailboxes that are connected.
func (s *Service) copyDue(ctx context.Context, now time.Time) (int64, error) {
	if s.demo {
		return 0, nil
	}
	rows, err := s.db.r.QueryContext(ctx, `SELECT DISTINCT mailbox_id FROM sent_copies`)
	if err != nil {
		return 0, err
	}
	var boxes []string
	for rows.Next() {
		var id string
		if err = rows.Scan(&id); err != nil {
			break
		}
		boxes = append(boxes, id)
	}
	if err = errors.Join(err, rows.Err(), rows.Close()); err != nil || len(boxes) == 0 {
		return 0, err
	}
	if _, err = s.db.w.ExecContext(ctx, `DELETE FROM sent_copies WHERE at < ?`, now.Add(-keepCopy).UnixMilli()); err != nil {
		return 0, err
	}
	for _, id := range boxes {
		w := s.worker(id)
		if w == nil {
			continue
		}
		if state, _ := w.status(); state != StateConnected || !s.hold("copy "+id) {
			continue // a new connection makes the clock look again
		}
		s.background(func(ctx context.Context) {
			err := s.copySent(ctx, w)
			s.mu.Lock()
			delete(s.busy, "copy "+id)
			s.mu.Unlock()
			if err == nil {
				s.nudge() // another one can have come in meanwhile
			} else {
				s.log.Warn().Err(err).Msg("The copy of a sent mail has to wait")
			}
		})
	}
	return 0, nil
}

func (s *Service) copySent(ctx context.Context, w *worker) error {
	for ctx.Err() == nil {
		var id, messageID string
		var raw []byte
		err := missing(s.db.r.QueryRowContext(ctx, `SELECT id, message_id, raw FROM sent_copies WHERE mailbox_id = ? ORDER BY at LIMIT 1`, w.box.ID).Scan(&id, &messageID, &raw))
		if errors.Is(err, ErrNotFound) {
			return nil
		}
		if err != nil {
			return err
		}
		if err = w.doFor(ctx, copyLimit, func() error {
			f, err := s.db.folderByRole(ctx, w.box.ID, RoleSent)
			if errors.Is(err, ErrNotFound) {
				f, err = w.create(ctx, "Sent", RoleSent)
			}
			if err != nil {
				return err
			}
			// It can be there already: some servers do it themselves, and an upload can have worked
			// while the answer got lost.
			if _, err = w.open(f); err != nil {
				return err
			}
			found, err := w.c.UIDSearch(&imap.SearchCriteria{Header: []imap.SearchCriteriaHeaderField{{Key: "Message-ID", Value: messageID}}}, nil).Wait()
			if err != nil {
				return err
			}
			if messageID == "" || len(found.AllUIDs()) == 0 {
				if err = w.append(f, raw, imap.FlagSeen); err != nil {
					return err
				}
			}
			if _, err = s.db.w.ExecContext(ctx, `DELETE FROM sent_copies WHERE id = ?`, id); err != nil {
				return err
			}
			return w.syncFolder(ctx, f, true)
		}); err != nil {
			return err
		}
	}
	return ctx.Err()
}
