package bridges

import (
	"context"
	"errors"
	"strings"

	"maunium.net/go/mautrix/bridgev2"
	"maunium.net/go/mautrix/id"

	"github.com/IAMichan/atrium/core/internal/model"
	"github.com/IAMichan/atrium/core/internal/store"
	"github.com/IAMichan/atrium/core/internal/t3code"
)

// The chats of T3 Code are the threads of coding agents. Besides writing, a person can stop such an
// agent, answer its questions, choose its model and start new ones.

var errNoAgent = errors.New("there is no coding agent in this chat")

// isAgentChat says whether the other side of a chat is a program: that it is busy is no draft.
func (mx *localMX) isAgentChat() bool { return mx.network == t3code.NetworkID }

func (m *Manager) agentsOf(ctx context.Context, chat *model.Chat) (t3code.Agents, *bridgev2.Portal, error) {
	if chat.Network != t3code.NetworkID {
		return nil, nil, errNoAgent
	}
	nb, ul, err := m.connectedLogin(ctx, chat.AccountID)
	if err != nil {
		return nil, nil, err
	}
	agents, ok := ul.Client.(t3code.Agents)
	if !ok {
		return nil, nil, errNoAgent
	}
	portal, err := nb.br.GetPortalByMXID(ctx, id.RoomID(chat.RoomID))
	if err != nil {
		return nil, nil, err
	}
	if portal == nil {
		return nil, nil, store.ErrNotFound
	}
	return agents, portal, nil
}

// Coder says how the coding agent of a chat is doing.
func (m *Manager) Coder(ctx context.Context, chat *model.Chat) (*model.Coder, error) {
	agents, portal, err := m.agentsOf(ctx, chat)
	if err != nil {
		return nil, err
	}
	return agents.Status(ctx, portal)
}

// CoderAct does something with the coding agent of a chat.
func (m *Manager) CoderAct(ctx context.Context, chat *model.Chat, a model.CoderAction) error {
	agents, portal, err := m.agentsOf(ctx, chat)
	if err != nil {
		return err
	}
	return agents.Act(ctx, portal, a)
}

// CoderChoices says what a new coding agent can be started with.
func (m *Manager) CoderChoices(ctx context.Context, accountID string) (*model.CoderChoices, error) {
	_, ul, err := m.connectedLogin(ctx, accountID)
	if err != nil {
		return nil, err
	}
	agents, ok := ul.Client.(t3code.Agents)
	if !ok {
		return nil, errNoAgent
	}
	return agents.Choices(ctx)
}

// CoderStart starts a coding agent and returns its chat.
func (m *Manager) CoderStart(ctx context.Context, accountID string, in model.CoderStart) (*model.Chat, error) {
	nb, ul, err := m.connectedLogin(ctx, accountID)
	if err != nil {
		return nil, err
	}
	agents, ok := ul.Client.(t3code.Agents)
	if !ok {
		return nil, errNoAgent
	}
	key, err := agents.Launch(ctx, in)
	if err != nil {
		return nil, err
	}
	portal, err := agents.Chat(ctx, key)
	if err != nil {
		return nil, err
	}
	return m.openRoom(ctx, nb, portal.MXID)
}

// coderChanged tells the app that Coder has something new to say about a chat.
func (m *Manager) coderChanged(portal *bridgev2.Portal) {
	m.store.Emit("coder.updated", map[string]string{"chat_id": store.ChatIDFromRoom(string(portal.MXID))})
}

// putAway repeats that a chat was archived, or taken back, on a network that can do that.
func (m *Manager) putAway(ctx context.Context, chat *model.Chat, away bool) {
	agents, portal, err := m.agentsOf(ctx, chat)
	if err != nil {
		return
	}
	go func() {
		if err := agents.PutAway(context.WithoutCancel(ctx), portal, away); err != nil {
			m.log.Warn().Str("reason", strings.TrimSpace(err.Error())).Msg("Could not settle a thread in T3 Code")
		}
	}()
}
