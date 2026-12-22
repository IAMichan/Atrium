package agent

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"strings"
	"sync"
	"time"

	"github.com/IAMichan/atrium/core/internal/mail"
)

// What an agent can ask for. The person answers in the app.
const (
	ActionAdd    = "add"
	ActionRemove = "remove"
	ActionMove   = "move" // several accounts at once, from another app

	ActionMailAdd    = "mail_add"
	ActionMailRemove = "mail_remove"
	ActionMailSend   = "mail_send"

	ActionMailRule       = "mail_rule" // make or change a rule
	ActionMailRuleRemove = "mail_rule_remove"
	ActionMailLeave      = "mail_unsubscribe"
)

// The states of a Request.
const (
	StatusWaiting  = "waiting"  // the person has not answered yet
	StatusAccepted = "accepted" // the person is signing in
	StatusDone     = "done"
	StatusDeclined = "declined"
	StatusExpired  = "expired"
	StatusFailed   = "failed" // the person said yes, but it did not work
)

const (
	requestTTL  = 15 * time.Minute
	keepFor     = time.Hour
	maxRequests = 10
	// MaxMove is how many accounts one request can move.
	MaxMove = 50
)

var (
	ErrTooMany   = errors.New("there are too many open requests; the user has to answer those in Atrium first")
	ErrNoRequest = errors.New("no such request")
	ErrFinished  = errors.New("this request is already finished")
)

// Request is one thing an agent asked for.
type Request struct {
	ID        string `json:"id"`
	Action    string `json:"action"`
	Network   string `json:"network"`
	FlowID    string `json:"flow_id,omitempty"`
	AccountID string `json:"account_id,omitempty"`
	// Source is the app to read the accounts from ("beeper"), Accounts the ones the agent names.
	Source   string        `json:"source,omitempty"`
	Accounts []MoveAccount `json:"accounts,omitempty"`
	// Mail is what the agent wants to send, Mailboxes what it wants to add, MailboxID which one it is about.
	Mail      *mail.Outgoing `json:"mail,omitempty"`
	Mailboxes []mail.New     `json:"mailboxes,omitempty"`
	MailboxID string         `json:"mailbox_id,omitempty"`
	// SendAt is when Mail goes out; 0 is right after the yes. OutboxID is the planned mail that gets
	// this time, and OutboxRev the version of it that the person sees.
	SendAt    int64  `json:"send_at,omitempty"`
	OutboxID  string `json:"outbox_id,omitempty"`
	OutboxRev int64  `json:"-"`
	// Rule is what the agent wants to make, change or remove, RuleHits how much mail in the inbox it
	// would hit now.
	Rule     *mail.Rule `json:"rule,omitempty"`
	RuleHits *int       `json:"rule_hits,omitempty"`
	// Leave is the mailing list to unsubscribe from, and how.
	Leave     *mail.Leaving `json:"unsubscribe,omitempty"`
	Error     string        `json:"error,omitempty"`
	Status    string        `json:"status"`
	CreatedAt int64         `json:"created_at"`
}

// MoveAccount is one account to connect. Label says whose it is, for the person.
type MoveAccount struct {
	Network string `json:"network"`
	Label   string `json:"label,omitempty"`
}

// IsMail says whether the core itself does what is asked once the person agrees.
func (r Request) IsMail() bool { return strings.HasPrefix(r.Action, "mail_") }

func (r Request) open() bool { return r.Status == StatusWaiting || r.Status == StatusAccepted }

type entry struct {
	Request
	changed chan struct{} // closed and replaced on every change
	timer   *time.Timer
}

// Requests holds the open requests in memory. A restart of the core forgets them.
type Requests struct {
	publish func(Request)

	mu   sync.Mutex
	list []*entry
}

// NewRequests calls publish on every change.
func NewRequests(publish func(Request)) *Requests { return &Requests{publish: publish} }

// Add registers a request. Asking twice for the same thing gives the request that is still open.
func (q *Requests) Add(r Request) (Request, error) {
	q.mu.Lock()
	defer q.mu.Unlock()
	open := 0
	for _, e := range q.list {
		if !e.open() {
			continue
		}
		if !r.IsMail() && e.Action == r.Action && e.Network == r.Network && (r.Action == ActionAdd || e.AccountID == r.AccountID) {
			return e.Request, nil
		}
		open++
	}
	if open >= maxRequests {
		return Request{}, ErrTooMany
	}
	b := make([]byte, 8)
	if _, err := rand.Read(b); err != nil {
		return Request{}, err
	}
	r.ID, r.Status, r.CreatedAt = hex.EncodeToString(b), StatusWaiting, time.Now().UnixMilli()
	e := &entry{Request: r, changed: make(chan struct{})}
	e.timer = time.AfterFunc(requestTTL, func() { _, _ = q.Set(r.ID, StatusExpired, "") })
	q.list = append(q.list, e)
	q.publish(r)
	return r, nil
}

// Open lists what still needs the person, oldest first.
func (q *Requests) Open() []Request {
	q.mu.Lock()
	defer q.mu.Unlock()
	out := []Request{}
	for _, e := range q.list {
		if e.open() {
			out = append(out, e.Request)
		}
	}
	return out
}

func (q *Requests) find(id string) *entry {
	for _, e := range q.list {
		if e.ID == id {
			return e
		}
	}
	return nil
}

// Get gives an open request.
func (q *Requests) Get(id string) (Request, error) {
	q.mu.Lock()
	defer q.mu.Unlock()
	e := q.find(id)
	if e == nil {
		return Request{}, ErrNoRequest
	}
	if !e.open() {
		return e.Request, ErrFinished
	}
	return e.Request, nil
}

// Take marks a waiting request as accepted, for one caller only: a double click sends one mail.
func (q *Requests) Take(id string) (Request, error) {
	q.mu.Lock()
	defer q.mu.Unlock()
	e := q.find(id)
	if e == nil {
		return Request{}, ErrNoRequest
	}
	if e.Status != StatusWaiting {
		return e.Request, ErrFinished
	}
	e.Status = StatusAccepted
	e.timer.Stop()
	return e.Request, nil
}

// Fail closes a request that was accepted but did not work.
func (q *Requests) Fail(id, problem string) (Request, error) {
	q.mu.Lock()
	if e := q.find(id); e != nil {
		e.Error = problem
	}
	q.mu.Unlock()
	return q.Set(id, StatusFailed, "")
}

// Set changes the status. accountID is the account that was added, if any.
func (q *Requests) Set(id, status, accountID string) (Request, error) {
	q.mu.Lock()
	defer q.mu.Unlock()
	e := q.find(id)
	if e == nil {
		return Request{}, ErrNoRequest
	}
	if !e.open() {
		return e.Request, ErrFinished
	}
	e.Status = status
	if accountID != "" {
		e.AccountID = accountID
	}
	if status == StatusAccepted {
		e.timer.Stop() // the person is busy with it, however long that takes
	}
	close(e.changed)
	e.changed = make(chan struct{})
	if !e.open() {
		e.timer.Stop()
		time.AfterFunc(keepFor, func() { q.forget(id) })
	}
	q.publish(e.Request)
	return e.Request, nil
}

// DeclineAll closes everything that is open, for when access is turned off.
func (q *Requests) DeclineAll() {
	for _, r := range q.Open() {
		_, _ = q.Set(r.ID, StatusDeclined, "")
	}
}

func (q *Requests) forget(id string) {
	q.mu.Lock()
	defer q.mu.Unlock()
	for i, e := range q.list {
		if e.ID == id {
			q.list = append(q.list[:i], q.list[i+1:]...)
			return
		}
	}
}

// Wait returns the request when it is finished, or as it is when ctx ends.
func (q *Requests) Wait(ctx context.Context, id string) (Request, error) {
	for {
		q.mu.Lock()
		e := q.find(id)
		if e == nil {
			q.mu.Unlock()
			return Request{}, ErrNoRequest
		}
		r, changed := e.Request, e.changed
		q.mu.Unlock()
		if !r.open() {
			return r, nil
		}
		select {
		case <-changed:
		case <-ctx.Done():
			return r, nil
		}
	}
}
