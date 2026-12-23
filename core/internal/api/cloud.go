package api

import (
	"net/http"
)

// syncCloud says whether an Atrium in the cloud can be had, and how the one of this account is.
func (s *Server) syncCloud(_ http.ResponseWriter, r *http.Request) (any, error) {
	c, err := s.Sync.CloudStatus(r.Context())
	return c, syncErr(err)
}

// syncSetCloud turns it on or off. Off removes the chats there, so the app asks first.
func (s *Server) syncSetCloud(w http.ResponseWriter, r *http.Request) (any, error) {
	var in struct {
		On *bool `json:"on"`
	}
	if err := decode(w, r, &in); err != nil {
		return nil, err
	}
	if in.On == nil {
		return nil, badRequest("Say whether it goes on or off")
	}
	if *in.On {
		if err := s.Sync.CloudOn(r.Context()); err != nil {
			return nil, syncErr(err)
		}
		return s.syncCloud(w, r)
	}
	was, err := s.Sync.CloudStatus(r.Context())
	if err != nil {
		return nil, syncErr(err)
	}
	if err = s.Sync.CloudOff(r.Context()); err != nil {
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
