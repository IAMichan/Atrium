package api

import (
	"net/http"
	"slices"
	"strings"
	"unicode/utf8"

	"github.com/IAMichan/atrium/core/internal/model"
)

func (s *Server) listNetworks(http.ResponseWriter, *http.Request) (any, error) {
	networks := s.Backend.Networks()
	if s.AlwaysOn {
		// Snapchat runs in a window of the desktop app, and a server has none.
		networks = slices.DeleteFunc(slices.Clone(networks), func(n model.Network) bool { return n.ID == "snapchat" })
	}
	return networks, nil
}

func (s *Server) listAccounts(_ http.ResponseWriter, r *http.Request) (any, error) {
	return s.Store.ListAccounts(r.Context())
}

func (s *Server) reconnect(_ http.ResponseWriter, r *http.Request) (any, error) {
	id := r.PathValue("id")
	if err := s.Backend.Reconnect(r.Context(), id); err != nil {
		return nil, err
	}
	return s.Store.GetAccount(r.Context(), id)
}

func (s *Server) deleteAccount(_ http.ResponseWriter, r *http.Request) (any, error) {
	id := r.PathValue("id")
	if _, err := s.Store.GetAccount(r.Context(), id); err != nil {
		return nil, err
	}
	return nil, s.Backend.Logout(r.Context(), id)
}

func (s *Server) startLogin(w http.ResponseWriter, r *http.Request) (any, error) {
	var in struct {
		Network string `json:"network"`
		FlowID  string `json:"flow_id"`
	}
	if err := decode(w, r, &in); err != nil {
		return nil, err
	}
	return s.Backend.StartLogin(r.Context(), in.Network, in.FlowID)
}

func (s *Server) submitLogin(w http.ResponseWriter, r *http.Request) (any, error) {
	var in model.LoginSubmit
	if err := decode(w, r, &in); err != nil {
		return nil, err
	}
	return s.Backend.SubmitLogin(r.Context(), r.PathValue("id"), in)
}

func (s *Server) waitLogin(w http.ResponseWriter, r *http.Request) (any, error) {
	var in struct {
		StepID string `json:"step_id"`
	}
	if err := decode(w, r, &in); err != nil {
		return nil, err
	}
	return s.Backend.WaitLogin(r.Context(), r.PathValue("id"), in.StepID)
}

func (s *Server) cancelLogin(_ http.ResponseWriter, r *http.Request) (any, error) {
	s.Backend.CancelLogin(r.PathValue("id"))
	return nil, nil
}

// patchAccount changes what only the user sees of an account: its own name.
func (s *Server) patchAccount(w http.ResponseWriter, r *http.Request) (any, error) {
	var in struct {
		CustomName *string `json:"custom_name"`
	}
	if err := decode(w, r, &in); err != nil {
		return nil, err
	}
	if in.CustomName == nil {
		return s.Store.GetAccount(r.Context(), r.PathValue("id"))
	}
	name := strings.TrimSpace(*in.CustomName)
	if utf8.RuneCountInString(name) > 40 || strings.ContainsAny(name, "\n\r\t") {
		return nil, badRequest("Use a name of at most 40 characters on one line")
	}
	return s.Store.SetAccountName(r.Context(), r.PathValue("id"), name)
}

// spaces lists the places with many chats of an account, such as Discord servers.
func (s *Server) spaces(_ http.ResponseWriter, r *http.Request) (any, error) {
	acc, err := s.Store.GetAccount(r.Context(), r.PathValue("id"))
	if err != nil {
		return nil, err
	}
	return s.Backend.Spaces(r.Context(), acc.ID)
}

// setSpace brings the chats of a place in or takes them out, and returns the new list.
func (s *Server) setSpace(w http.ResponseWriter, r *http.Request) (any, error) {
	var in struct {
		On *bool `json:"on"`
	}
	if err := decode(w, r, &in); err != nil {
		return nil, err
	}
	if in.On == nil {
		return nil, badRequest("on is missing")
	}
	acc, err := s.Store.GetAccount(r.Context(), r.PathValue("id"))
	if err != nil {
		return nil, err
	}
	if err = s.Backend.SetSpace(r.Context(), acc.ID, r.PathValue("space"), *in.On); err != nil {
		return nil, err
	}
	return s.Backend.Spaces(r.Context(), acc.ID)
}
