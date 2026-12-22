// Package webhost lets a network connector use a web client that only runs in a browser. The core
// has no browser, but the desktop app does: the app runs the page and this package carries requests
// to it and events back. The app collects requests with a long poll, so the core never connects out.
package webhost

import (
	"context"
	"encoding/json"
	"errors"
	"strconv"
	"sync"
	"time"
)

// ErrNoHost is returned when no desktop app collects requests, for example when atriumd runs alone.
var ErrNoHost = errors.New("this network needs the Atrium desktop app to be open")

// pickUp is how long a request waits for the app to collect it.
const pickUp = 20 * time.Second

// Command is a request for the app.
type Command struct {
	ID      string `json:"id"`
	Network string `json:"network"`
	// Session names the page, one per account.
	Session string `json:"session"`
	Op      string `json:"op"`
	Args    any    `json:"args,omitempty"`
}

// Event is something that happened on a page.
type Event struct {
	Session string          `json:"session"`
	Type    string          `json:"type"`
	Data    json.RawMessage `json:"data,omitempty"`
}

// Result answers a Command.
type Result struct {
	Data  json.RawMessage `json:"data,omitempty"`
	Error string          `json:"error,omitempty"`
}

type call struct {
	picked chan struct{}
	done   chan Result
}

// Host passes requests to the app and events to the connectors.
type Host struct {
	mu     sync.Mutex
	next   uint64
	queue  []Command
	wake   chan struct{}
	calls  map[string]*call
	subs   map[string]*subscriber
	pickUp time.Duration
}

func New() *Host {
	return &Host{wake: make(chan struct{}), calls: map[string]*call{}, subs: map[string]*subscriber{}, pickUp: pickUp}
}

// Call asks the app to do something and decodes the answer into out, which may be nil.
func (h *Host) Call(ctx context.Context, network, session, op string, args, out any) error {
	c := &call{picked: make(chan struct{}), done: make(chan Result, 1)}
	h.mu.Lock()
	h.next++
	id := strconv.FormatUint(h.next, 10)
	h.calls[id] = c
	h.queue = append(h.queue, Command{ID: id, Network: network, Session: session, Op: op, Args: args})
	close(h.wake)
	h.wake = make(chan struct{})
	h.mu.Unlock()
	defer h.drop(id)

	timer := time.NewTimer(h.pickUp)
	defer timer.Stop()
	select {
	case <-c.picked:
	case <-timer.C:
		return ErrNoHost
	case <-ctx.Done():
		return ctx.Err()
	}
	select {
	case res := <-c.done:
		if res.Error != "" {
			return errors.New(res.Error)
		}
		if out == nil || len(res.Data) == 0 {
			return nil
		}
		return json.Unmarshal(res.Data, out)
	case <-ctx.Done():
		return ctx.Err()
	}
}

// drop forgets a call and takes it back when the app did not collect it yet.
func (h *Host) drop(id string) {
	h.mu.Lock()
	defer h.mu.Unlock()
	delete(h.calls, id)
	for i, c := range h.queue {
		if c.ID == id {
			h.queue = append(h.queue[:i:i], h.queue[i+1:]...)
			return
		}
	}
}

// Poll returns the waiting requests, or none after the given time.
func (h *Host) Poll(ctx context.Context, wait time.Duration) []Command {
	timer := time.NewTimer(wait)
	defer timer.Stop()
	for {
		h.mu.Lock()
		// An app that went away must not take requests with it.
		if len(h.queue) > 0 && ctx.Err() == nil {
			out := h.queue
			h.queue = nil
			for _, c := range out {
				close(h.calls[c.ID].picked)
			}
			h.mu.Unlock()
			return out
		}
		wake := h.wake
		h.mu.Unlock()
		select {
		case <-wake:
		case <-timer.C:
			return []Command{}
		case <-ctx.Done():
			return []Command{}
		}
	}
}

// Resolve gives the answer to a request. One that nobody waits for any more is ignored.
func (h *Host) Resolve(id string, res Result) {
	h.mu.Lock()
	c := h.calls[id]
	h.mu.Unlock()
	if c == nil {
		return
	}
	select {
	case c.done <- res:
	default:
	}
}

// subscriber hands events to its function one at a time and in order, without holding up the app.
type subscriber struct {
	mu    sync.Mutex
	queue []Event
	busy  bool
	gone  bool
	fn    func(Event)
}

func (s *subscriber) push(e Event) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.gone {
		return
	}
	s.queue = append(s.queue, e)
	if !s.busy {
		s.busy = true
		go s.run()
	}
}

func (s *subscriber) run() {
	for {
		s.mu.Lock()
		if s.gone || len(s.queue) == 0 {
			s.busy = false
			s.mu.Unlock()
			return
		}
		e := s.queue[0]
		s.queue = s.queue[1:]
		s.mu.Unlock()
		s.fn(e)
	}
}

// Subscribe sends the events of a session to fn, in place of an earlier subscriber.
func (h *Host) Subscribe(session string, fn func(Event)) (cancel func()) {
	s := &subscriber{fn: fn}
	h.mu.Lock()
	old := h.subs[session]
	h.subs[session] = s
	h.mu.Unlock()
	old.close()
	return func() {
		h.mu.Lock()
		if h.subs[session] == s {
			delete(h.subs, session)
		}
		h.mu.Unlock()
		s.close()
	}
}

func (s *subscriber) close() {
	if s == nil {
		return
	}
	s.mu.Lock()
	s.gone, s.queue = true, nil
	s.mu.Unlock()
}

// Dispatch passes an event on. Events of unknown sessions are ignored.
func (h *Host) Dispatch(e Event) {
	h.mu.Lock()
	s := h.subs[e.Session]
	h.mu.Unlock()
	if s != nil {
		s.push(e)
	}
}
