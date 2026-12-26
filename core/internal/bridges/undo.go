package bridges

import (
	"context"
	"time"

	"maunium.net/go/mautrix/id"

	"github.com/IAMichan/atrium/core/internal/model"
	"github.com/IAMichan/atrium/core/internal/store"
)

// changeKept is how long the answer of the network to a change is waited for.
const changeKept = time.Hour

// change is an edit or a delete that shows here already and that the network did not answer yet.
type change struct {
	chatID, messageID string
	since             time.Time
	// before and text are for an edit: what the message was, and what it became.
	before *store.MessageText
	text   string
}

// remember keeps a change until the network took or refused it.
func (m *Manager) remember(evtID id.EventID, c change) {
	c.since = time.Now()
	m.changes.Range(func(k, v any) bool {
		if time.Since(v.(change).since) > changeKept {
			m.changes.Delete(k)
		}
		return true
	})
	m.changes.Store(evtID, c)
}

// changeRefused tells the user that an edit or a delete did not reach the others, who still see the
// message as it was. The text of an edit goes back to that too; a deleted message stays away here.
func (m *Manager) changeRefused(ctx context.Context, evtID id.EventID, reason string) error {
	v, ok := m.changes.LoadAndDelete(evtID)
	if !ok {
		return nil
	}
	c, action := v.(change), "delete"
	if c.before != nil {
		action = "edit"
		if msg, err := m.store.GetMessage(ctx, c.messageID); err == nil && msg.Status == model.StatusFailed {
			return nil // nobody has the message itself; it goes with the new text when it is sent again
		}
		// An edit on top of this one goes back to what the others see, not to this.
		m.changes.Range(func(k, v any) bool {
			if later := v.(change); later.messageID == c.messageID && later.before != nil && later.before.Text == c.text {
				later.before = c.before
				m.changes.CompareAndSwap(k, v, later)
			}
			return true
		})
		if err := m.store.UndoEdit(ctx, c.messageID, c.text, *c.before); err != nil {
			return err
		}
	}
	m.store.Emit("change.refused", model.ChangeRefused{ChatID: c.chatID, MessageID: c.messageID, Action: action, Reason: reason})
	return nil
}
