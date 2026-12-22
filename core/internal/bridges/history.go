package bridges

import (
	"context"
	"errors"
	"time"

	"maunium.net/go/mautrix/bridgev2"
	"maunium.net/go/mautrix/id"

	"github.com/IAMichan/atrium/core/internal/model"
	"github.com/IAMichan/atrium/core/internal/store"
)

// historyTimeout is how long an answer may take. WhatsApp asks the phone, which can be slow.
const historyTimeout = 45 * time.Second

var errHistoryLate = errors.New("the network did not send older messages in time, try again later")

// LoadHistory asks the network for one more batch of messages from before the oldest one here. It
// reports whether there may be more after that. By itself Atrium only imports the last few
// hundred messages of a chat; this is how the user goes further back.
func (m *Manager) LoadHistory(ctx context.Context, chat *model.Chat) (more bool, err error) {
	if ended, err := m.store.HistoryEnded(ctx, chat.ID); err != nil || ended {
		return false, err
	}
	nb, ul, err := m.connectedLogin(ctx, chat.AccountID)
	if err != nil {
		return false, err
	}
	if _, ok := ul.Client.(bridgev2.BackfillingNetworkAPI); !ok {
		return false, nil
	}
	portal, err := nb.br.GetPortalByMXID(ctx, id.RoomID(chat.RoomID))
	if err != nil {
		return false, err
	}
	if portal == nil {
		return false, store.ErrNotFound
	}
	tasks := nb.br.DB.BackfillTask
	task, err := tasks.GetNextForPortal(ctx, portal.PortalKey, true)
	if err != nil || task == nil {
		return false, err
	}
	// The bridge stops importing by itself after a number of batches. A task that is done before
	// that number is done because the network has nothing older.
	limit := nb.br.Config.Backfill.Queue.MaxBatches
	parked := task.IsDone
	if parked {
		// Where the phone has the rest, "done" only means that nothing more came by itself.
		if task.BatchCount < limit && !nb.conn.HistoryOnPhone {
			return false, m.store.EndHistory(ctx, chat.ID)
		}
		// Count from zero for this one batch, and keep the automatic import away from it.
		task.IsDone, task.QueueDone, task.BatchCount = false, true, 0
		task.NextDispatchMinTS = time.Now()
		if err = tasks.Update(ctx, task); err != nil {
			return false, err
		}
	}
	runErr := nb.runBackfill(ctx, ul, portal)
	ctx = context.WithoutCancel(ctx)
	if task, err = tasks.GetNextForPortal(ctx, portal.PortalKey, true); err != nil || task == nil {
		return false, errors.Join(runErr, err)
	}
	if parked && !task.IsDone { // there may be more: wait for the user to ask again
		task.IsDone, task.QueueDone, task.BatchCount = true, true, limit
		if err = tasks.Update(ctx, task); err != nil {
			return true, errors.Join(runErr, err)
		}
	}
	more = !task.IsDone || task.BatchCount >= limit
	if !more && runErr == nil {
		return false, m.store.EndHistory(ctx, chat.ID)
	}
	return more, runErr
}

// runBackfill imports one batch and waits until it is stored.
func (nb *netBridge) runBackfill(ctx context.Context, ul *bridgev2.UserLogin, portal *bridgev2.Portal) error {
	ctx, cancel := context.WithTimeout(ctx, historyTimeout)
	defer cancel()
	done := make(chan error, 1)
	go nb.br.WakeupBackfillQueue(&bridgev2.ManualBackfill{
		Source: ul, Portal: portal, RequestCtx: ctx,
		DoneCallback: func(err error) {
			select {
			case done <- err:
			default:
			}
		},
	})
	select {
	case err := <-done:
		return err
	case <-ctx.Done():
		if errors.Is(ctx.Err(), context.DeadlineExceeded) {
			return errHistoryLate
		}
		return ctx.Err()
	}
}
