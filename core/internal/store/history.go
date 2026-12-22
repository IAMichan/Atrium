package store

import (
	"context"
	"database/sql"
	"errors"

	"github.com/IAMichan/atrium/core/internal/model"
)

// HistoryEnded says whether the very first message of a chat is here.
func (s *Store) HistoryEnded(ctx context.Context, chatID string) (ended bool, err error) {
	err = s.r.QueryRowContext(ctx, `SELECT EXISTS (SELECT 1 FROM history_ends WHERE chat_id = ?)`, chatID).Scan(&ended)
	return ended, err
}

// EndHistory remembers that there is nothing older than what is here.
func (s *Store) EndHistory(ctx context.Context, chatID string) error {
	_, err := s.w.ExecContext(ctx, `INSERT OR IGNORE INTO history_ends (chat_id) SELECT id FROM chats WHERE id = ?`, chatID)
	return err
}

// HistoryTodo lists the chats of a network that may have older messages: people before groups, and
// what was used last first. total counts the finished ones too.
func (s *Store) HistoryTodo(ctx context.Context, network string) (todo []*model.Chat, total int, err error) {
	if err = s.r.QueryRowContext(ctx, `SELECT count(*) FROM chats WHERE network = ? AND kind IN ('dm', 'group')`, network).Scan(&total); err != nil {
		return nil, 0, err
	}
	rows, err := s.r.QueryContext(ctx, `
		SELECT id FROM chats c WHERE network = ? AND kind IN ('dm', 'group')
			AND NOT EXISTS (SELECT 1 FROM history_ends h WHERE h.chat_id = c.id)
		ORDER BY kind = 'group', last_activity_at DESC`, network)
	if err != nil {
		return nil, 0, err
	}
	var ids []string
	for rows.Next() {
		var id string
		if err = rows.Scan(&id); err != nil {
			_ = rows.Close()
			return nil, 0, err
		}
		ids = append(ids, id)
	}
	if err = errors.Join(rows.Err(), rows.Close()); err != nil {
		return nil, 0, err
	}
	for _, id := range ids {
		c, err := s.GetChat(ctx, id)
		if err != nil {
			return nil, 0, err
		}
		todo = append(todo, c)
	}
	return todo, total, nil
}

// CountNetworkMessages is how many messages of a network are here.
func (s *Store) CountNetworkMessages(ctx context.Context, network string) (n int, err error) {
	err = s.r.QueryRowContext(ctx, `SELECT count(*) FROM messages WHERE chat_id IN (SELECT id FROM chats WHERE network = ?)`, network).Scan(&n)
	return n, err
}

// CoreState reads something the core remembers, "" when it does not.
func (s *Store) CoreState(ctx context.Context, name string) (value string, err error) {
	err = s.r.QueryRowContext(ctx, `SELECT value FROM core_state WHERE name = ?`, name).Scan(&value)
	if errors.Is(err, sql.ErrNoRows) {
		return "", nil
	}
	return value, err
}

// SetCoreState remembers something; "" forgets it.
func (s *Store) SetCoreState(ctx context.Context, name, value string) error {
	if value == "" {
		_, err := s.w.ExecContext(ctx, `DELETE FROM core_state WHERE name = ?`, name)
		return err
	}
	_, err := s.w.ExecContext(ctx, `INSERT INTO core_state (name, value) VALUES (?, ?)
		ON CONFLICT (name) DO UPDATE SET value = excluded.value`, name, value)
	return err
}

// PublishHistory tells the app how far the import of older messages is.
func (s *Store) PublishHistory(h model.HistoryImport) { s.emit("history.updated", h) }
