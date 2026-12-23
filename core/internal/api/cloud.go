package api

import (
	"context"
	"net/http"
	"time"

	"github.com/IAMichan/atrium/core/internal/sync"
	"github.com/IAMichan/atrium/core/internal/sync/proto"
)

// syncCloud says whether an Atrium in the cloud can be had, and how the one of this account is.
func (s *Server) syncCloud(_ http.ResponseWriter, r *http.Request) (any, error) {
	c, err := s.Sync.CloudStatus(r.Context())
	return c, syncErr(err)
}

// syncSetCloud turns it on or off, or locks and unlocks it. Off removes the chats there, so the app
// asks first.
func (s *Server) syncSetCloud(w http.ResponseWriter, r *http.Request) (any, error) {
	var in struct {
		On     *bool `json:"on"`
		Locked *bool `json:"locked"`
	}
	if err := decode(w, r, &in); err != nil {
		return nil, err
	}
	ctx := r.Context()
	switch {
	case in.On == nil && in.Locked == nil || in.On != nil && in.Locked != nil:
		return nil, badRequest("Say whether it goes on or off, or is locked or unlocked")
	case in.Locked != nil && *in.Locked:
		if err := s.Sync.CloudLock(ctx); err != nil {
			return nil, syncErr(err)
		}
		return s.syncCloud(w, r)
	case in.Locked != nil:
		if err := s.Sync.CloudUnlock(ctx, true); err != nil {
			return nil, syncErr(err)
		}
		return s.syncCloud(w, r)
	case *in.On:
		if err := s.Sync.CloudOn(ctx); err != nil {
			return nil, syncErr(err)
		}
		s.lookAtCloud()
		return s.syncCloud(w, r)
	}
	was, err := s.Sync.CloudStatus(ctx)
	if err != nil {
		return nil, syncErr(err)
	}
	if err = s.Sync.CloudOff(ctx); err != nil {
		return nil, syncErr(err)
	}
	// An app that showed those chats goes back to its own.
	if f := s.Sync.Following(); f != nil && f.ID == was.DeviceID {
		if err = s.Sync.SetFollow(nil); err != nil {
			return nil, err
		}
		s.agentRequests.DeclineAll()
		s.Hub.Publish(sourceChanged, nil)
	}
	return s.syncCloud(w, r)
}

const (
	cloudTick    = 2 * time.Second  // how soon a new sign-in is noticed
	cloudSoon    = 6 * time.Second  // while it is starting
	cloudOften   = 2 * time.Minute  // how long the cloud waits for its key at most, with an app open
	cloudSeldom  = 30 * time.Minute // without one
	cloudPatient = 10 * time.Minute // how long a computer that has nothing yet waits for the cloud
)

func (s *Server) lookAtCloud() {
	select {
	case s.cloudKick <- struct{}{}:
	default:
	}
}

// KeepCloud runs until ctx ends. It unlocks the cloud of the person when that started again. And it
// makes a new computer the same as the others: when nothing is connected here and the person did not
// choose otherwise, the app shows the chats of the cloud as soon as they sign in.
func (s *Server) KeepCloud(ctx context.Context) {
	t := time.NewTicker(cloudTick)
	defer t.Stop()
	var login *sync.WebLogin
	var next, since time.Time
	for {
		select {
		case <-ctx.Done():
			return
		case <-s.cloudKick:
			next, since = time.Time{}, time.Now()
		case <-t.C:
		}
		now := s.Sync.WebLogin()
		if now != login {
			next, since = time.Time{}, time.Now()
		}
		if login = now; login == nil || time.Now().Before(next) {
			continue
		}
		cctx, stop := context.WithTimeout(ctx, 30*time.Second)
		wait := s.keepCloud(cctx)
		stop()
		if wait == cloudSoon && time.Since(since) > cloudPatient {
			wait = cloudOften
		}
		next = time.Now().Add(wait)
	}
}

// keepCloud looks once, and says when to look again.
func (s *Server) keepCloud(ctx context.Context) time.Duration {
	c, err := s.Sync.KeepCloud(ctx)
	switch {
	case err != nil:
		s.Log.Debug().Err(err).Msg("Could not look at the cloud")
		return cloudOften
	case !c.Available:
		return cloudSeldom
	case c.State != proto.CloudOn || !s.isNew(ctx):
		return cloudOften
	}
	all, err := s.Source.Sources(ctx)
	if err != nil {
		return cloudSoon
	}
	for _, o := range all {
		if o.AlwaysOn && o.ID == c.DeviceID && s.isNew(ctx) {
			if err = s.show(&sync.Follow{ID: o.ID, Name: o.Name}); err != nil {
				s.Log.Warn().Err(err).Msg("Could not show the chats of the cloud")
			}
			return cloudOften
		}
	}
	return cloudSoon
}

// isNew says whether there is nothing here that showing other chats would hide.
func (s *Server) isNew(ctx context.Context) bool {
	if s.Source == nil || s.Sync.SourceChosen() {
		return false
	}
	accounts, err := s.Store.ListAccounts(ctx)
	return err == nil && len(accounts) == 0
}
