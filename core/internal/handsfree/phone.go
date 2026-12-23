package handsfree

import (
	"context"
	"crypto/subtle"
	"embed"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io/fs"
	"net"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"
)

// The page for a phone, and the address that a shortcut of Siri calls.
//
// It is a listener of its own, apart from the API of the core: it can only talk and listen, and it
// has another key. It is open to this computer only. The person puts a tunnel in front of it to
// use it on the way, so everything here is written as if it is on the internet.

//go:embed page
var pageFiles embed.FS

const (
	turnBody = 32 << 10
	newsWait = 25 * time.Second
	turnWait = 90 * time.Second
	atOnce   = 32
)

type phone struct {
	s  *Service
	id string // tells this Atrium from another one behind an address

	mu      sync.Mutex
	server  *http.Server
	port    int
	problem string
	turns   chan struct{}
}

func newPhone(s *Service) *phone {
	return &phone{s: s, id: hex.EncodeToString(random(16)), turns: make(chan struct{}, atOnce)}
}

// apply opens, moves or closes the listener.
func (p *phone) apply(c Config) {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.server != nil && (!c.Phone || p.port != c.Port) {
		_ = p.server.Close()
		p.server = nil
	}
	if p.problem = ""; !c.Phone || p.server != nil {
		return
	}
	ln, err := net.Listen("tcp", net.JoinHostPort("127.0.0.1", strconv.Itoa(c.Port)))
	if err != nil {
		p.problem = "Port " + strconv.Itoa(c.Port) + " is in use by another program"
		p.s.o.Log.Warn().Err(err).Msg("The hands-free page could not be opened")
		return
	}
	srv := &http.Server{
		Handler: p.handler(), ReadHeaderTimeout: 10 * time.Second, ReadTimeout: 20 * time.Second, IdleTimeout: 2 * time.Minute, MaxHeaderBytes: 16 << 10,
		BaseContext: func(net.Listener) context.Context { return p.s.ctx },
	}
	p.server, p.port = srv, c.Port
	go func() {
		if err := srv.Serve(ln); !errors.Is(err, http.ErrServerClosed) {
			p.s.o.Log.Warn().Err(err).Msg("The hands-free page stopped")
		}
	}()
}

func (p *phone) close() {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.server != nil {
		_ = p.server.Close()
		p.server = nil
	}
}

func (p *phone) state() (bool, string) {
	p.mu.Lock()
	defer p.mu.Unlock()
	return p.server != nil, p.problem
}

func (p *phone) handler() http.Handler {
	mux := http.NewServeMux()
	files, _ := fs.Sub(pageFiles, "page")
	mux.Handle("GET /", http.FileServerFS(files))
	mux.HandleFunc("GET /api/hello", func(w http.ResponseWriter, _ *http.Request) {
		answer(w, http.StatusOK, map[string]string{"app": "atrium", "id": p.id})
	})
	mux.HandleFunc("POST /api/turn", p.withKey(p.turn))
	mux.HandleFunc("GET /api/news", p.withKey(p.news))
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		h.Set("Content-Security-Policy", "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; manifest-src 'self'; media-src blob:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'")
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("Referrer-Policy", "no-referrer")
		h.Set("Permissions-Policy", "camera=(), geolocation=()")
		h.Set("X-Robots-Tag", "noindex, nofollow")
		h.Set("Cache-Control", "no-cache")
		mux.ServeHTTP(w, r)
	})
}

func answer(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

// refuse answers in a way that Siri can read out as well.
func (p *phone) refuse(w http.ResponseWriter, status int, nl, en string) {
	say := p.s.lang().say(nl, en)
	answer(w, status, map[string]any{"say": say, "next": "end", "end": true, "error": say})
}

// withKey lets in who has the key. It is 24 random bytes, so guessing is no use.
func (p *phone) withKey(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		key, ok := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
		if !ok || subtle.ConstantTimeCompare([]byte(strings.TrimSpace(key)), []byte(p.s.key())) != 1 {
			p.refuse(w, http.StatusUnauthorized, "De sleutel klopt niet. Stel handsfree opnieuw in vanuit Atrium.", "The key is not right. Set up hands-free again from Atrium.")
			return
		}
		next(w, r)
	}
}

func (p *phone) turn(w http.ResponseWriter, r *http.Request) {
	select {
	case p.turns <- struct{}{}:
		defer func() { <-p.turns }()
	default:
		p.refuse(w, http.StatusTooManyRequests, "Atrium is druk. Probeer het zo nog eens.", "Atrium is busy. Try again in a moment.")
		return
	}
	var in Turn
	if json.NewDecoder(http.MaxBytesReader(w, r.Body, turnBody)).Decode(&in) != nil {
		p.refuse(w, http.StatusBadRequest, "Dat bericht kon ik niet lezen.", "I could not read that request.")
		return
	}
	// The app has conversations of its own.
	in.Client = "phone:" + in.Client
	// Someone who cycles into a tunnel loses the connection, and not the message that was sent.
	ctx, cancel := context.WithTimeout(context.WithoutCancel(r.Context()), turnWait)
	defer cancel()
	out := p.s.Hear(ctx, in)
	next := "listen"
	if out.End {
		next = "end"
	}
	// For a shortcut a word is easier to compare than true or false.
	answer(w, http.StatusOK, struct {
		Answer
		Next string `json:"next"`
	}{out, next})
}

func (p *phone) news(w http.ResponseWriter, r *http.Request) {
	after, _ := strconv.ParseInt(r.URL.Query().Get("after"), 10, 64)
	ctx, cancel := context.WithTimeout(r.Context(), newsWait)
	defer cancel()
	last, news := p.s.After(ctx, after)
	if news == nil {
		news = []Announcement{}
	}
	answer(w, http.StatusOK, map[string]any{"last": last, "news": news, "lang": p.s.lang()})
}

// ErrAddress is for an address that does not lead here.
var ErrAddress = errors.New("Another program answers at that address")

// CheckAddress finds out whether the public address of the person ends up at this Atrium.
func (s *Service) CheckAddress(ctx context.Context) error {
	c := s.Config()
	if c.Address == "" {
		return errors.New("Fill in the address first")
	}
	if on, _ := s.phone.state(); !on {
		return errors.New("Turn on the page for your phone first")
	}
	ctx, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, c.Address+"/api/hello", nil)
	if err != nil {
		return err
	}
	res, err := pushClient.Do(req)
	if err != nil {
		return errors.New("Nothing answers at that address. Is the tunnel on?")
	}
	defer func() { _ = res.Body.Close() }()
	var hello struct{ App, ID string }
	if json.NewDecoder(http.MaxBytesReader(nil, res.Body, 4<<10)).Decode(&hello) != nil || hello.App != "atrium" || hello.ID != s.phone.id {
		return ErrAddress
	}
	return nil
}
