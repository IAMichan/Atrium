package bridges

import (
	"context"
	"sync"
	"time"

	"maunium.net/go/mautrix/bridgev2"
	"maunium.net/go/mautrix/bridgev2/networkid"
	"maunium.net/go/mautrix/id"

	"github.com/IAMichan/atrium/core/internal/model"
)

// A line is the connection of an account, for a network where Atrium can look after it. A
// connection can be dead without anybody noticing: Wi-Fi changed, the router forgot it. Everything
// that is sent then waits for an answer that never comes. The connector finds out by itself, but
// only after minutes.
type line interface {
	// up tells whether there is a connection, as far as is known.
	up() bool
	// alive asks the server for a sign of life.
	alive(ctx context.Context) bool
	// reset drops the connection and makes a new one. What waits for an answer goes again.
	reset()
	// lost tells whether an error means that the connection went away under a message.
	lost(err error) bool
	// prepare gets what the first message to a chat needs, so that it can leave at once.
	prepare(ctx context.Context, chat networkid.PortalID) error
}

// lineOf returns the line of an account, or nil. A variable for the tests.
var lineOf = func(client bridgev2.NetworkAPI) line { return whatsAppLine(client) }

const (
	// aliveWait is how long the server may take for a sign of life.
	aliveWait = 5 * time.Second
	// aliveFor is how long a sign of life counts, so ten messages do not ask ten times.
	aliveFor = 2 * time.Second
	// openedFor is the same for a chat that is opened.
	openedFor = 20 * time.Second
	// preparedFor is how long a chat is not prepared again.
	preparedFor = time.Minute
	prepareWait = 15 * time.Second
)

type lineState struct {
	mu   sync.Mutex
	good time.Time
}

type lineStates struct {
	mu       sync.Mutex
	lines    map[string]*lineState // by account
	prepared map[string]time.Time  // by chat
}

func (s *lineStates) of(accountID string) *lineState {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.lines == nil {
		s.lines = make(map[string]*lineState)
	}
	st := s.lines[accountID]
	if st == nil {
		st = &lineState{}
		s.lines[accountID] = st
	}
	return st
}

// due tells whether a chat should be prepared, and notes that it is.
func (s *lineStates) due(chatID string) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	now := time.Now()
	for c, at := range s.prepared {
		if now.Sub(at) > preparedFor {
			delete(s.prepared, c)
		}
	}
	if _, recent := s.prepared[chatID]; recent {
		return false
	}
	if s.prepared == nil {
		s.prepared = make(map[string]time.Time)
	}
	s.prepared[chatID] = now
	return true
}

func (m *Manager) renewIfDead(ctx context.Context, accountID string, l line) bool {
	return m.checkLine(ctx, accountID, l, aliveFor)
}

// checkLine renews the connection when the server gives no sign of life, and tells whether it did.
func (m *Manager) checkLine(ctx context.Context, accountID string, l line, fresh time.Duration) bool {
	st := m.lines.of(accountID)
	st.mu.Lock()
	defer st.mu.Unlock()
	if time.Since(st.good) < fresh || !l.up() {
		return false
	}
	actx, cancel := context.WithTimeout(ctx, aliveWait)
	defer cancel()
	if l.alive(actx) {
		st.good = time.Now()
		return false
	}
	if ctx.Err() != nil || !l.up() { // it is being renewed already
		return false
	}
	m.log.Warn().Str("account_id", accountID).Msg("The connection does not answer, making a new one")
	l.reset()
	return true
}

// Prepare gets a chat ready for the first message, in the background. The app calls it when a chat
// is opened: the connection is tried before there is something to send, and what the network has to
// be asked first (which devices someone has, who is in a group) is here by the time of Enter. The
// other side does not notice.
func (m *Manager) Prepare(chat *model.Chat) {
	if chat.ReadOnly || !m.lines.due(chat.ID) {
		return
	}
	go func() {
		ctx, cancel := context.WithTimeout(m.ctx, prepareWait)
		defer cancel()
		nb, ul, err := m.findLogin(ctx, chat.AccountID)
		if err != nil || signedOut(ul) {
			return
		}
		l := lineOf(ul.Client)
		for l != nil && !l.up() {
			if !pause(ctx, lineTick) {
				return
			}
		}
		// A new version can do more in a chat than the one that stored it.
		if connected(ul) {
			nb.mx.ensureResolved(id.RoomID(chat.RoomID))
		}
		if l == nil {
			return
		}
		m.checkLine(ctx, chat.AccountID, l, openedFor)
		portal, err := nb.br.GetPortalByMXID(ctx, id.RoomID(chat.RoomID))
		if err != nil || portal == nil {
			return
		}
		if err = l.prepare(ctx, portal.ID); err != nil {
			m.log.Debug().Err(err).Str("network", chat.Network).Msg("Could not prepare a chat for sending")
		}
	}()
}
