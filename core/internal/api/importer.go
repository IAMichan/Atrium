package api

import (
	"context"
	"errors"
	"net/http"

	"github.com/IAMichan/atrium/core/internal/beeper"
)

// importRoutes read which accounts the person has in another app, to connect the same ones here.
func (s *Server) importRoutes(route func(string, handlerFunc)) {
	route("POST /v1/import/beeper", func(_ http.ResponseWriter, r *http.Request) (any, error) {
		id, address, err := s.beeper.Start(r.Context())
		if err != nil {
			return nil, err
		}
		return map[string]string{"id": id, "url": address}, nil
	})
	route("POST /v1/import/beeper/{id}/wait", func(_ http.ResponseWriter, r *http.Request) (any, error) {
		ctx, cancel := context.WithTimeout(r.Context(), agentWait)
		defer cancel()
		accounts, ready, err := s.beeper.Wait(ctx, r.PathValue("id"))
		if errors.Is(err, beeper.ErrNoImport) {
			return nil, &apiError{http.StatusNotFound, "not_found", "This import does not exist (any more)"}
		}
		if err != nil {
			return nil, err
		}
		return map[string]any{"ready": ready, "accounts": accounts}, nil
	})
	route("DELETE /v1/import/beeper/{id}", func(_ http.ResponseWriter, r *http.Request) (any, error) {
		s.beeper.Cancel(r.PathValue("id"))
		return nil, nil
	})
}
