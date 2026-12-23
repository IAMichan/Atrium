package api

import (
	"context"
	"net/http"

	"github.com/IAMichan/atrium/core/internal/model"
)

// resender and preparer are implemented by the bridge manager. Optional, like mediaRetrier: in the
// demo nothing fails and there is no connection to look after.
type resender interface {
	Resend(ctx context.Context, chat *model.Chat, msg *model.Message) (*model.Message, error)
}

type preparer interface {
	Prepare(chat *model.Chat)
}

// retry sends one of the user's messages again that failed.
func (s *Server) retry(_ http.ResponseWriter, r *http.Request) (any, error) {
	msg, err := s.Store.GetMessage(r.Context(), r.PathValue("id"))
	if err != nil {
		return nil, err
	}
	if !msg.Sender.IsMe || msg.Deleted {
		return nil, badRequest("Only your own messages can be sent again")
	}
	rs, ok := s.Backend.(resender)
	if !ok || msg.Status != model.StatusFailed {
		return msg, nil
	}
	chat, err := s.Store.GetChat(r.Context(), msg.ChatID)
	if err != nil {
		return nil, err
	}
	return rs.Resend(r.Context(), chat, msg)
}

// prepare gets a chat ready for a first message. It answers at once.
func (s *Server) prepare(_ http.ResponseWriter, r *http.Request) (any, error) {
	chat, err := s.Store.GetChat(r.Context(), r.PathValue("id"))
	if err != nil {
		return nil, err
	}
	if p, ok := s.Backend.(preparer); ok {
		p.Prepare(chat)
	}
	return nil, nil
}
