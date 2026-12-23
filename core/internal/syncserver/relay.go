package syncserver

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"sync"
	"time"

	"github.com/coder/websocket"
	"golang.org/x/time/rate"

	"github.com/IAMichan/atrium/core/internal/sync/crypt"
	"github.com/IAMichan/atrium/core/internal/sync/proto"
)

// The relay connects a browser to a computer of the same account. A computer that takes
// browsers keeps one WebSocket open here. For every browser it opens another one, and the
// server passes the messages of the two on to each other. They are sealed with keys it does
// not have, and nothing of them is stored or logged.

const (
	relayTicketTTL  = 30 * time.Second
	relayAnswerTime = 15 * time.Second
	relayPing       = 25 * time.Second
	maxRelayHosts   = 10 // computers of one account
	maxRelayClients = 16 // browsers, and apps that follow it, on one computer
	maxRelayTickets = 16 // of one account
	// What one computer may pass on, so nobody uses the server as a free tunnel.
	relayBytesPerSecond = 4 << 20
	relayBurst          = 16 << 20
)

// relayRecheck is how often an open connection looks whether both sides are still signed in.
// A change of the account makes it look at once.
var relayRecheck = 15 * time.Second

type relay struct {
	mu      sync.Mutex
	hosts   map[string]map[string]*relayHost // account, device
	tickets map[string]relayTicket
	waiting map[string]*relayWait
}

type relayHost struct {
	id, session string
	label       []byte
	since       time.Time
	conn        *websocket.Conn
	clients     int
	limit       *rate.Limiter
}

type relayTicket struct {
	user    *user
	host    string
	expires time.Time
}

// relayWait is a browser until its computer answered.
type relayWait struct {
	user, host string
	answer     chan *relayAnswer
}

type relayAnswer struct {
	conn *websocket.Conn
	done chan struct{} // closed when the browser is gone
}

func newRelay() *relay {
	return &relay{hosts: map[string]map[string]*relayHost{}, tickets: map[string]relayTicket{}, waiting: map[string]*relayWait{}}
}

// errHijacked ends a handler whose connection became a WebSocket: nothing is written any more.
var errHijacked = fmt.Errorf("the connection was a websocket: %w", context.Canceled)

func acceptSocket(w http.ResponseWriter, r *http.Request) (*websocket.Conn, error) {
	// Neither side relies on cookies: a computer sends its token and a browser a ticket that
	// works once. So another site has nothing to use here, and the Origin does not matter.
	conn, err := websocket.Accept(w, r, &websocket.AcceptOptions{InsecureSkipVerify: true})
	if err != nil {
		return nil, errHijacked // Accept wrote the answer
	}
	conn.SetReadLimit(proto.RelayMaxMessage)
	return conn, nil
}

// relayHost is the connection a computer keeps open while it takes browsers.
func (s *Server) relayHost(u *user, w http.ResponseWriter, r *http.Request) (any, error) {
	label, err := base64.StdEncoding.DecodeString(r.Header.Get(proto.RelayLabelHeader))
	if err != nil || len(label) > 2048 {
		return nil, bad("Invalid request")
	}
	h := &relayHost{id: u.SessionID, session: u.SessionID, label: label, since: s.now(), limit: rate.NewLimiter(relayBytesPerSecond, relayBurst)}
	s.relay.mu.Lock()
	_, again := s.relay.hosts[u.ID][h.id]
	full := !again && len(s.relay.hosts[u.ID]) >= maxRelayHosts
	s.relay.mu.Unlock()
	if full {
		return nil, tooMany()
	}
	conn, err := acceptSocket(w, r)
	if err != nil {
		return nil, err
	}
	defer func() { _ = conn.CloseNow() }()
	h.conn = conn

	s.relay.mu.Lock()
	if s.relay.hosts[u.ID] == nil {
		s.relay.hosts[u.ID] = map[string]*relayHost{}
	}
	old := s.relay.hosts[u.ID][h.id]
	s.relay.hosts[u.ID][h.id] = h
	s.relay.mu.Unlock()
	if old != nil {
		_ = old.conn.CloseNow() // the same computer connected again before the old connection was noticed dead
	}
	defer func() {
		s.relay.mu.Lock()
		defer s.relay.mu.Unlock()
		if s.relay.hosts[u.ID][h.id] == h {
			delete(s.relay.hosts[u.ID], h.id)
			if len(s.relay.hosts[u.ID]) == 0 {
				delete(s.relay.hosts, u.ID)
			}
		}
	}()
	ctx := conn.CloseRead(r.Context())
	s.relayWatch(ctx, u.ID, []string{h.session}, conn)
	return nil, errHijacked
}

// relayWatch keeps connections alive until ctx ends, one stops answering, or one of the
// sessions was signed out or is from before a new key.
func (s *Server) relayWatch(ctx context.Context, userID string, sessions []string, conns ...*websocket.Conn) {
	ping, check := time.NewTicker(relayPing), time.NewTicker(relayRecheck)
	defer ping.Stop()
	defer check.Stop()
	for {
		changed, forget := s.wait(userID)
		for _, id := range sessions {
			if !s.sessionLives(ctx, id) {
				forget()
				return
			}
		}
		select {
		case <-ctx.Done():
			forget()
			return
		case <-changed:
		case <-check.C:
		case <-ping.C:
			for _, c := range conns {
				pctx, stop := context.WithTimeout(ctx, 10*time.Second)
				err := c.Ping(pctx)
				stop()
				if err != nil {
					forget()
					return
				}
			}
		}
		forget()
	}
}

func (s *Server) sessionLives(ctx context.Context, id string) bool {
	var n int
	err := s.db.QueryRowContext(ctx, `SELECT count(*) FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.id = ? AND s.epoch >= u.key_epoch`, id).Scan(&n)
	return err == nil && n == 1
}

// relayHosts lists the computers a browser can connect to now.
func (s *Server) relayHosts(u *user, _ http.ResponseWriter, _ *http.Request) (any, error) {
	s.relay.mu.Lock()
	defer s.relay.mu.Unlock()
	out := []proto.RelayHost{}
	for _, h := range s.relay.hosts[u.ID] {
		out = append(out, proto.RelayHost{ID: h.id, Label: h.label, Since: h.since.UnixMilli()})
	}
	return out, nil
}

func (s *Server) relayTicket(u *user, w http.ResponseWriter, r *http.Request) (any, error) {
	var in proto.RelayTicketRequest
	if err := decode(w, r, maxSmallBody, &in); err != nil {
		return nil, err
	}
	s.relay.mu.Lock()
	defer s.relay.mu.Unlock()
	if s.relay.hosts[u.ID][in.Host] == nil {
		return nil, hostGone()
	}
	now, mine := s.now(), 0
	for t, v := range s.relay.tickets {
		if now.After(v.expires) {
			delete(s.relay.tickets, t)
		} else if v.user.ID == u.ID {
			mine++
		}
	}
	if mine >= maxRelayTickets {
		return nil, tooMany()
	}
	ticket := base64.RawURLEncoding.EncodeToString(crypt.Random(32))
	s.relay.tickets[ticket] = relayTicket{user: u, host: in.Host, expires: now.Add(relayTicketTTL)}
	return proto.RelayTicketResponse{Ticket: ticket}, nil
}

func hostGone() error {
	return &apiErr{404, "host_offline", "That computer is not connected right now"}
}

// relayClient is the connection of a browser. The ticket in the address works once.
func (s *Server) relayClient(w http.ResponseWriter, r *http.Request) (any, error) {
	ticket := r.URL.Query().Get("ticket")
	s.relay.mu.Lock()
	t, ok := s.relay.tickets[ticket]
	delete(s.relay.tickets, ticket)
	if !ok || s.now().After(t.expires) {
		s.relay.mu.Unlock()
		return nil, &apiErr{401, "unauthorized", "Ask for a new ticket"}
	}
	h := s.relay.hosts[t.user.ID][t.host]
	if h == nil {
		s.relay.mu.Unlock()
		return nil, hostGone()
	}
	if h.clients >= maxRelayClients {
		s.relay.mu.Unlock()
		return nil, tooMany()
	}
	h.clients++
	id := newID()
	wait := &relayWait{user: t.user.ID, host: t.host, answer: make(chan *relayAnswer)}
	s.relay.waiting[id] = wait
	s.relay.mu.Unlock()

	stopWaiting := func() {
		s.relay.mu.Lock()
		delete(s.relay.waiting, id)
		s.relay.mu.Unlock()
	}
	defer func() {
		stopWaiting()
		s.relay.mu.Lock()
		h.clients--
		s.relay.mu.Unlock()
	}()

	conn, err := acceptSocket(w, r)
	if err != nil {
		return nil, err
	}
	defer func() { _ = conn.CloseNow() }()
	ctx, cancel := context.WithTimeout(r.Context(), relayAnswerTime)
	defer cancel()
	notice, _ := json.Marshal(proto.RelayNotice{Open: id})
	if err = h.conn.Write(ctx, websocket.MessageText, notice); err == nil {
		select {
		case a := <-wait.answer:
			stopWaiting()
			s.relayPipe(r.Context(), t.user.ID, []string{t.user.SessionID, h.session}, h.limit, conn, a.conn)
			close(a.done)
			return nil, errHijacked
		case <-ctx.Done():
		}
	}
	_ = conn.Close(websocket.StatusTryAgainLater, "the computer did not answer")
	return nil, errHijacked
}

// relayAccept is the connection a computer opens for one browser.
func (s *Server) relayAccept(u *user, w http.ResponseWriter, r *http.Request) (any, error) {
	id := r.PathValue("id")
	s.relay.mu.Lock()
	wait := s.relay.waiting[id]
	if wait == nil || wait.user != u.ID || wait.host != u.SessionID {
		s.relay.mu.Unlock()
		return nil, notFound()
	}
	delete(s.relay.waiting, id) // one answer
	s.relay.mu.Unlock()
	conn, err := acceptSocket(w, r)
	if err != nil {
		return nil, err
	}
	defer func() { _ = conn.CloseNow() }()
	a := &relayAnswer{conn: conn, done: make(chan struct{})}
	select {
	case wait.answer <- a:
		<-a.done
	case <-time.After(relayAnswerTime): // the browser left
	case <-r.Context().Done():
	}
	return nil, errHijacked
}

// relayPipe passes messages on until one side stops.
func (s *Server) relayPipe(ctx context.Context, userID string, sessions []string, limit *rate.Limiter, a, b *websocket.Conn) {
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	var wg sync.WaitGroup
	pass := func(from, to *websocket.Conn) {
		defer wg.Done()
		defer cancel()
		for {
			typ, msg, err := from.Read(ctx)
			if err != nil || typ != websocket.MessageBinary {
				return
			}
			if err = limit.WaitN(ctx, len(msg)); err != nil {
				return
			}
			wctx, stop := context.WithTimeout(ctx, 30*time.Second)
			err = to.Write(wctx, websocket.MessageBinary, msg)
			stop()
			if err != nil {
				return
			}
		}
	}
	wg.Add(2)
	go pass(a, b)
	go pass(b, a)
	s.relayWatch(ctx, userID, sessions, a, b)
	cancel()
	wg.Wait()
	for _, c := range []*websocket.Conn{a, b} {
		if err := c.CloseNow(); err != nil && !errors.Is(err, context.Canceled) {
			s.log.Debug("relay connection was already closed")
		}
	}
}
