package api

import (
	"encoding/json"
	"net/http"
	"time"

	"github.com/IAMichan/atrium/core/internal/webhost"
)

const (
	webHostWait = 25 * time.Second
	// A page of chats with their names and texts fits in this many times over.
	maxWebHostBody = 16 << 20
	// A result can be a file of 64 MB (see inject.js), which base64 makes a third larger.
	maxWebHostResult = 96 << 20
)

// webHostRoutes are for the desktop app, which runs the web client of a network that has no other way in.
func (s *Server) webHostRoutes(route func(string, handlerFunc)) {
	if s.WebHost == nil {
		return
	}
	route("POST /v1/webhost/poll", s.webHostPoll)
	route("POST /v1/webhost/results/{id}", s.webHostResult)
	route("POST /v1/webhost/events", s.webHostEvents)
}

func (s *Server) webHostPoll(_ http.ResponseWriter, r *http.Request) (any, error) {
	return map[string]any{"commands": s.WebHost.Poll(r.Context(), webHostWait)}, nil
}

func (s *Server) webHostResult(w http.ResponseWriter, r *http.Request) (any, error) {
	var res webhost.Result
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxWebHostResult)).Decode(&res); err != nil {
		return nil, badRequest("Invalid JSON body")
	}
	s.WebHost.Resolve(r.PathValue("id"), res)
	return nil, nil
}

func (s *Server) webHostEvents(w http.ResponseWriter, r *http.Request) (any, error) {
	var body struct {
		Events []webhost.Event `json:"events"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxWebHostBody)).Decode(&body); err != nil {
		return nil, badRequest("Invalid JSON body")
	}
	for _, e := range body.Events {
		s.WebHost.Dispatch(e)
	}
	return nil, nil
}
