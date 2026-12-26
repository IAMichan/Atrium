package api

import (
	"context"
	"net/http"
	"sync"

	"github.com/IAMichan/atrium/core/internal/handsfree"
	"github.com/IAMichan/atrium/core/internal/model"
	"github.com/IAMichan/atrium/core/internal/t3code"
)

// steersAgents is implemented by the bridge manager. Optional, like mediaRetrier.
type steersAgents interface {
	Coder(ctx context.Context, chat *model.Chat) (*model.Coder, error)
	CoderAct(ctx context.Context, chat *model.Chat, a model.CoderAction) error
	CoderChoices(ctx context.Context, accountID string) (*model.CoderChoices, error)
	CoderStart(ctx context.Context, accountID string, in model.CoderStart) (*model.Chat, error)
}

var errNoCoder = &apiError{http.StatusNotFound, "not_found", "There is no coding agent here"}

// mayStartAgents keeps a browser elsewhere from letting agents work on the computer of the person:
// an agent can run any program there, so a browser that was left open would give the computer away.
// On an always-on Atrium the person gave it a key for exactly this when they connected T3 Code.
func (s *Server) mayStartAgents(r *http.Request) error {
	if isRemote(r) && !s.AlwaysOn {
		return &apiError{http.StatusForbidden, "not_from_here", "From a browser you can only read what coding agents do on this computer"}
	}
	return nil
}

// maySteer is mayStartAgents for everything that puts words or files in a chat.
func (s *Server) maySteer(r *http.Request, chat *model.Chat) error {
	if chat.Network != t3code.NetworkID {
		return nil
	}
	return s.mayStartAgents(r)
}

func (s *Server) coder(_ http.ResponseWriter, r *http.Request) (any, error) {
	b, chat, err := s.coderOf(r)
	if err != nil {
		return nil, err
	}
	out, err := b.Coder(r.Context(), chat)
	if err == nil && s.mayStartAgents(r) != nil {
		out.Control = false
	}
	return out, err
}

func (s *Server) coderOf(r *http.Request) (steersAgents, *model.Chat, error) {
	chat, err := s.chat(r)
	if err != nil {
		return nil, nil, err
	}
	b, ok := s.Backend.(steersAgents)
	if !ok || chat.Network != t3code.NetworkID {
		return nil, nil, errNoCoder
	}
	return b, chat, nil
}

// actCoder does something with the agent and answers with how it is doing after that.
func (s *Server) actCoder(w http.ResponseWriter, r *http.Request) (any, error) {
	var in model.CoderAction
	if err := decode(w, r, &in); err != nil {
		return nil, err
	}
	b, chat, err := s.coderOf(r)
	if err != nil {
		return nil, err
	}
	if err = s.maySteer(r, chat); err != nil {
		return nil, err
	}
	if err = b.CoderAct(r.Context(), chat, in); err != nil {
		return nil, err
	}
	return b.Coder(r.Context(), chat)
}

func (s *Server) coderChoices(_ http.ResponseWriter, r *http.Request) (any, error) {
	b, acc, err := s.coderAccount(r)
	if err != nil {
		return nil, err
	}
	out, err := b.CoderChoices(r.Context(), acc)
	if err == nil && s.mayStartAgents(r) != nil {
		out.Control = false
	}
	return out, err
}

func (s *Server) coderAccount(r *http.Request) (steersAgents, string, error) {
	acc, err := s.Store.GetAccount(r.Context(), r.PathValue("id"))
	if err != nil {
		return nil, "", err
	}
	b, ok := s.Backend.(steersAgents)
	if !ok || acc.Network != t3code.NetworkID {
		return nil, "", errNoCoder
	}
	return b, acc.ID, nil
}

func (s *Server) startCoder(w http.ResponseWriter, r *http.Request) (any, error) {
	var in model.CoderStart
	if err := decode(w, r, &in); err != nil {
		return nil, err
	}
	b, acc, err := s.coderAccount(r)
	if err != nil {
		return nil, err
	}
	if err = s.mayStartAgents(r); err != nil {
		return nil, err
	}
	return b.CoderStart(r.Context(), acc, in)
}

// t3Here is T3 Code on this computer. It is never asked of a followed Atrium: that one is elsewhere.
var t3Here = sync.OnceValue(func() *handsfree.T3 { return &handsfree.T3{} })

// getT3 says whether T3 Code is on this computer, and whether T3 Connect makes it reachable.
func (s *Server) getT3(_ http.ResponseWriter, _ *http.Request) (any, error) {
	if s.Demo {
		return handsfree.Doors{}, nil
	}
	return t3Here().Doors(), nil
}

// pairT3 makes a code for one sign-in to T3 Code on this computer, for the window that then uses it
// to connect the account.
func (s *Server) pairT3(w http.ResponseWriter, r *http.Request) (any, error) {
	var in struct {
		Read bool `json:"read"`
		// Away asks for the address that works from another computer.
		Away bool `json:"away"`
	}
	if err := decode(w, r, &in); err != nil {
		return nil, err
	}
	if s.Demo {
		return nil, badRequest("T3 Code is not on this computer")
	}
	return t3Here().Pair(r.Context(), in.Read, in.Away)
}
