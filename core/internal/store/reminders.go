package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"slices"

	"github.com/IAMichan/atrium/core/internal/model"
)

const reminderSelect = `
SELECT r.id, r.chat_id, r.message_id, r.note, r.at, r.if_no_reply, r.created_at,
	COALESCE(NULLIF(c.custom_title, ''), NULLIF(c.title, ''), i.name, ''), COALESCE(m.text, '')
FROM reminders r
JOIN chats c ON c.id = r.chat_id
LEFT JOIN identities i ON c.kind = 'dm' AND i.network = c.network AND i.remote_id = c.other_remote_id
LEFT JOIN messages m ON m.id = r.message_id`

func (s *Store) queryReminders(ctx context.Context, where string, args ...any) ([]*model.Reminder, error) {
	rows, err := s.w.QueryContext(ctx, reminderSelect+where, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []*model.Reminder{}
	for rows.Next() {
		var r model.Reminder
		var ifNoReply int
		if err = rows.Scan(&r.ID, &r.ChatID, &r.MessageID, &r.Note, &r.At, &ifNoReply, &r.CreatedAt, &r.ChatTitle, &r.Text); err != nil {
			return nil, err
		}
		r.IfNoReply, r.Text = ifNoReply == 1, truncate(r.Text, 200)
		out = append(out, &r)
	}
	return out, rows.Err()
}

func (s *Store) GetReminder(ctx context.Context, id string) (*model.Reminder, error) {
	list, err := s.queryReminders(ctx, ` WHERE r.id = ?`, id)
	if err != nil {
		return nil, err
	}
	if len(list) == 0 {
		return nil, ErrNotFound
	}
	return list[0], nil
}

// ListReminders returns all reminders, soonest first.
func (s *Store) ListReminders(ctx context.Context) ([]*model.Reminder, error) {
	return s.queryReminders(ctx, ` ORDER BY r.at`)
}

// SaveReminder creates or replaces a reminder.
func (s *Store) SaveReminder(ctx context.Context, r model.Reminder) (*model.Reminder, error) {
	_, err := s.w.ExecContext(ctx, `
		INSERT INTO reminders (id, chat_id, message_id, note, at, if_no_reply, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)
		ON CONFLICT (id) DO UPDATE SET note = excluded.note, at = excluded.at, if_no_reply = excluded.if_no_reply`,
		r.ID, r.ChatID, r.MessageID, r.Note, r.At, b2i(r.IfNoReply), now())
	if err != nil {
		return nil, err
	}
	out, err := s.GetReminder(ctx, r.ID)
	if err == nil {
		s.emit("reminder.updated", out)
	}
	return out, err
}

func (s *Store) RemoveReminder(ctx context.Context, id string) error {
	res, err := s.w.ExecContext(ctx, `DELETE FROM reminders WHERE id = ?`, id)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return ErrNotFound
	}
	s.emit("reminder.removed", map[string]string{"id": id})
	return nil
}

func (s *Store) cancelRemindersOnReply(ctx context.Context, chatID string) error {
	list, err := s.queryReminders(ctx, ` WHERE r.chat_id = ? AND r.if_no_reply = 1`, chatID)
	if err != nil {
		return err
	}
	for _, r := range list {
		if err = s.RemoveReminder(ctx, r.ID); err != nil && !errors.Is(err, ErrNotFound) {
			return err
		}
	}
	return nil
}

// FireReminders brings back every chat whose reminder is due. It emits
// reminder.fired, so the app can show a notification.
//
// The reminder going away, the chat coming back and the announcement being
// recorded happen in one transaction: a crash leaves either all of it or none.
// The announcement is sent after that and removed once sent, so one that a crash
// interrupted is sent at the next call (at least once, never lost).
func (s *Store) FireReminders(ctx context.Context) error {
	return s.FireRemindersExcept(ctx, nil)
}

// FireRemindersExcept is FireReminders without the due reminders for which hold is true: they stay.
func (s *Store) FireRemindersExcept(ctx context.Context, hold func(*model.Reminder) bool) error {
	if err := s.flushPending(ctx); err != nil {
		return err
	}
	due, err := s.queryReminders(ctx, ` WHERE r.at <= ? ORDER BY r.at`, now())
	if err != nil {
		return err
	}
	if hold != nil {
		due = slices.DeleteFunc(due, hold)
	}
	if len(due) == 0 {
		return nil
	}
	tx, err := s.w.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()
	for _, r := range due {
		if _, err = tx.ExecContext(ctx, `DELETE FROM reminders WHERE id = ?`, r.ID); err != nil {
			return err
		}
		if _, err = tx.ExecContext(ctx, `
			UPDATE chats SET unread_count = MAX(unread_count, 1), archived = 0, snoozed_until = NULL WHERE id = ?`, r.ChatID); err != nil {
			return err
		}
		body, _ := json.Marshal(r)
		if _, err = tx.ExecContext(ctx, `INSERT INTO pending_events (type, data, created_at) VALUES ('reminder.fired', ?, ?)`, string(body), now()); err != nil {
			return err
		}
	}
	if err = tx.Commit(); err != nil {
		return err
	}
	for _, r := range due {
		s.emit("reminder.removed", map[string]string{"id": r.ID})
		_, _ = s.emitChat(ctx, r.ChatID)
	}
	return s.flushPending(ctx)
}

// flushPending sends the announcements that were recorded and not yet sent.
func (s *Store) flushPending(ctx context.Context) error {
	rows, err := s.w.QueryContext(ctx, `SELECT id, type, data FROM pending_events ORDER BY id`)
	if err != nil {
		return err
	}
	type ev struct {
		id        int64
		typ, data string
	}
	var list []ev
	for rows.Next() {
		var e ev
		if err = rows.Scan(&e.id, &e.typ, &e.data); err != nil {
			_ = rows.Close()
			return err
		}
		list = append(list, e)
	}
	_ = rows.Close()
	for _, e := range list {
		s.emit(e.typ, json.RawMessage(e.data))
		if _, err = s.w.ExecContext(ctx, `DELETE FROM pending_events WHERE id = ?`, e.id); err != nil {
			return err
		}
	}
	return nil
}

// NextReminder is when the next reminder is due, 0 when there is none.
func (s *Store) NextReminder(ctx context.Context) int64 {
	var at sql.NullInt64
	_ = s.r.QueryRowContext(ctx, `SELECT MIN(at) FROM reminders`).Scan(&at)
	return at.Int64
}
