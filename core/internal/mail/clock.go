package mail

import (
	"context"
	"time"
)

// One loop does everything that has a time: mail to send, mail to bring back, answers that did not
// come. It sleeps until the first of them, and looks once a minute anyway because the clock can
// change and the computer can sleep.

const clockMax = time.Minute

func (s *Service) runClock(ctx context.Context) {
	defer s.wg.Done()
	for {
		wait := clockMax
		if next := s.tick(ctx, time.Now()); next > 0 {
			wait = min(max(time.Until(time.UnixMilli(next)), 20*time.Millisecond), clockMax)
		}
		t := time.NewTimer(wait)
		select {
		case <-ctx.Done():
			t.Stop()
			return
		case <-s.nudged:
		case <-t.C:
		}
		t.Stop()
	}
}

// tick does what is due and gives the time of the next thing, or 0.
func (s *Service) tick(ctx context.Context, now time.Time) (next int64) {
	for _, fn := range []func(context.Context, time.Time) (int64, error){s.sendDue, s.copyDue, s.wake, s.remind} {
		at, err := fn(ctx, now)
		if err != nil && ctx.Err() == nil {
			s.log.Warn().Err(err).Msg("Something with a time could not be done")
		}
		if at > 0 && (next == 0 || at < next) {
			next = at
		}
	}
	return next
}

// nudge makes the loop look again, because something got another time.
func (s *Service) nudge() {
	select {
	case s.nudged <- struct{}{}:
	default:
	}
}

// background runs fn while the service is open. Close waits for it.
func (s *Service) background(fn func(ctx context.Context)) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.ctx == nil || s.ctx.Err() != nil {
		return
	}
	ctx := s.ctx
	s.wg.Go(func() { fn(ctx) })
}
