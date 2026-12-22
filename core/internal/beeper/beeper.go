// Package beeper reads which accounts someone has in Beeper on the same computer, so Atrium can
// offer to connect the same ones. It uses Beeper's own local API with the person's approval, asks
// for read access only, takes the list of accounts and gives the access back right away.
// Sign-ins and messages are not read: Beeper has no way to hand them over.
package beeper

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"
)

// DefaultBase is where Beeper Desktop serves its API.
const DefaultBase = "http://127.0.0.1:23373"

const (
	approveTime = 5 * time.Minute
	maxAnswer   = 4 << 20
)

var (
	ErrNotRunning = errors.New("Beeper does not answer. Open Beeper, turn on the Desktop API in its settings under Integrations, and try again")
	ErrDenied     = errors.New("Beeper did not get your approval")
	ErrTimeout    = errors.New("the approval in Beeper took too long. Try again")
	ErrNoImport   = errors.New("no such import")
)

// Account is one account found in Beeper.
type Account struct {
	// Network is the Atrium id, empty when Atrium does not know the network.
	Network string `json:"network"`
	Name    string `json:"name"`            // of the network
	Label   string `json:"label,omitempty"` // whose account it is
	Phone   string `json:"phone,omitempty"`
	User    string `json:"username,omitempty"`
}

// Importer runs at most one import at a time.
type Importer struct {
	Base   string
	client *http.Client

	mu  sync.Mutex
	cur *run
}

type run struct {
	id       string
	verifier string
	state    string
	redirect string
	clientID string
	stop     func()
	done     chan struct{}
	accounts []Account
	err      error
}

func New() *Importer {
	return &Importer{Base: DefaultBase, client: &http.Client{
		Timeout: 20 * time.Second,
		// Straight to this computer: no proxy, and no redirect to anywhere else.
		Transport:     &http.Transport{DisableKeepAlives: true},
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
	}}
}

// Running says whether Beeper answers.
func (im *Importer) Running(ctx context.Context) bool {
	ctx, cancel := context.WithTimeout(ctx, 2*time.Second)
	defer cancel()
	var info struct{ App struct{ Name string } }
	return im.do(ctx, "GET", "/v1/info", "", nil, "", &info) == nil && strings.Contains(info.App.Name, "Beeper")
}

func (im *Importer) do(ctx context.Context, method, path, contentType string, body io.Reader, token string, out any) error {
	req, err := http.NewRequestWithContext(ctx, method, im.Base+path, body)
	if err != nil {
		return err
	}
	if contentType != "" {
		req.Header.Set("Content-Type", contentType)
	}
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	res, err := im.client.Do(req)
	if err != nil {
		return ErrNotRunning
	}
	defer func() { _ = res.Body.Close() }()
	if res.StatusCode >= 300 {
		return fmt.Errorf("Beeper refused the request (%d)", res.StatusCode)
	}
	if out == nil {
		return nil
	}
	if err = json.NewDecoder(io.LimitReader(res.Body, maxAnswer)).Decode(out); err != nil {
		return errors.New("Beeper gave an answer that Atrium does not understand")
	}
	return nil
}

func random() (string, error) {
	b := make([]byte, 32)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	return base64.RawURLEncoding.EncodeToString(b), nil
}

// Start prepares the import. The person has to open the returned address and approve it there.
func (im *Importer) Start(ctx context.Context) (id, address string, err error) {
	if !im.Running(ctx) {
		return "", "", ErrNotRunning
	}
	r := &run{done: make(chan struct{})}
	for _, s := range []*string{&r.id, &r.verifier, &r.state} {
		if *s, err = random(); err != nil {
			return "", "", err
		}
	}
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return "", "", err
	}
	r.redirect = "http://" + ln.Addr().String() + "/callback"
	var client struct {
		ClientID string `json:"client_id"`
	}
	body, _ := json.Marshal(map[string]any{
		"client_name": "Atrium", "redirect_uris": []string{r.redirect}, "scope": "read",
		"grant_types": []string{"authorization_code"}, "response_types": []string{"code"}, "token_endpoint_auth_method": "none",
	})
	if err = im.do(ctx, "POST", "/oauth/register", "application/json", strings.NewReader(string(body)), "", &client); err != nil {
		_ = ln.Close()
		return "", "", err
	}
	r.clientID = client.ClientID

	runCtx, cancel := context.WithTimeout(context.Background(), approveTime)
	r.stop = cancel
	codes := make(chan string, 1)
	srv := &http.Server{ReadHeaderTimeout: 5 * time.Second, Handler: r.callback(ln.Addr().String(), codes)}
	go func() { _ = srv.Serve(ln) }()
	go func() {
		defer close(r.done)
		defer cancel()
		select {
		case code := <-codes:
			if code == "" {
				r.err = ErrDenied
			} else {
				r.accounts, r.err = im.fetch(runCtx, r, code)
			}
		case <-runCtx.Done():
			r.err = ErrTimeout
		}
		sctx, scancel := context.WithTimeout(context.Background(), 2*time.Second)
		defer scancel()
		_ = srv.Shutdown(sctx)
	}()

	im.mu.Lock()
	if im.cur != nil {
		im.cur.stop()
	}
	im.cur = r
	im.mu.Unlock()

	challenge := sha256.Sum256([]byte(r.verifier))
	q := url.Values{
		"client_id": {r.clientID}, "redirect_uri": {r.redirect}, "response_type": {"code"}, "scope": {"read"}, "state": {r.state},
		"code_challenge": {base64.RawURLEncoding.EncodeToString(challenge[:])}, "code_challenge_method": {"S256"},
	}
	return r.id, im.Base + "/oauth/authorize?" + q.Encode(), nil
}

// callback receives the browser after the person answered in Beeper.
func (r *run) callback(host string, codes chan<- string) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
		q := req.URL.Query()
		if req.Host != host || req.URL.Path != "/callback" || subtle.ConstantTimeCompare([]byte(q.Get("state")), []byte(r.state)) != 1 {
			http.NotFound(w, req)
			return
		}
		select {
		case codes <- q.Get("code"):
		default: // answered before
		}
		h := w.Header()
		h.Set("Content-Type", "text/html; charset=utf-8")
		h.Set("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'")
		h.Set("Referrer-Policy", "no-referrer")
		_, _ = io.WriteString(w, `<!doctype html><title>Atrium</title><body style="font:16px system-ui;text-align:center;padding-top:20vh">You can close this tab and go back to Atrium.`)
	})
}

func (im *Importer) fetch(ctx context.Context, r *run, code string) ([]Account, error) {
	const form = "application/x-www-form-urlencoded"
	var token struct {
		AccessToken string `json:"access_token"`
	}
	q := url.Values{
		"grant_type": {"authorization_code"}, "code": {code}, "code_verifier": {r.verifier},
		"client_id": {r.clientID}, "redirect_uri": {r.redirect},
	}
	if err := im.do(ctx, "POST", "/oauth/token", form, strings.NewReader(q.Encode()), "", &token); err != nil {
		return nil, err
	}
	// Once is enough: Atrium does not keep access to Beeper.
	defer func() {
		rctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		_ = im.do(rctx, "POST", "/oauth/revoke", form, strings.NewReader(url.Values{"token": {token.AccessToken}}.Encode()), "", nil)
	}()
	var raw []struct {
		AccountID string `json:"accountID"`
		Network   string `json:"network"`
		Bridge    struct {
			ID   string `json:"id"`
			Type string `json:"type"`
		} `json:"bridge"`
		User struct {
			FullName    string `json:"fullName"`
			Username    string `json:"username"`
			PhoneNumber string `json:"phoneNumber"`
			Email       string `json:"email"`
		} `json:"user"`
	}
	if err := im.do(ctx, "GET", "/v1/accounts", "", nil, token.AccessToken, &raw); err != nil {
		return nil, err
	}
	out := []Account{}
	for _, a := range raw {
		kind := a.Bridge.Type
		if kind == "" {
			kind = a.AccountID // before Beeper 4.2.785
		}
		if kind == "matrix" || a.Network == "Beeper" {
			continue // the Beeper account itself
		}
		acc := Account{Network: NetworkID(kind), Name: a.Network, Phone: a.User.PhoneNumber, User: a.User.Username}
		if acc.Network == "" {
			acc.Network = NetworkID(a.Network)
		}
		if acc.Name == "" {
			acc.Name = kind
		}
		for _, label := range []string{a.User.FullName, a.User.Username, a.User.PhoneNumber, a.User.Email} {
			if label != "" {
				acc.Label = label
				break
			}
		}
		out = append(out, acc)
	}
	return out, nil
}

// NetworkID finds the Atrium network for a name or bridge of another app, such as "discordgo",
// "local-whatsapp" or "Facebook Messenger". Empty when there is none.
func NetworkID(name string) string {
	n := strings.ToLower(name)
	n = strings.TrimPrefix(n, "local-")
	for _, m := range [][2]string{
		{"whatsapp", "whatsapp"}, {"telegram", "telegram"}, {"signal", "signal"}, {"instagram", "instagram"},
		{"gmessages", "gmessages"}, {"google messages", "gmessages"}, {"androidsms", "gmessages"},
		{"messenger", "messenger"}, {"facebook", "messenger"}, {"linkedin", "linkedin"}, {"slack", "slack"},
		{"discord", "discord"}, {"twitter", "twitter"}, {"bluesky", "bluesky"}, {"bsky", "bluesky"}, {"snapchat", "snapchat"},
	} {
		if strings.HasPrefix(n, m[0]) {
			return m[1]
		}
	}
	if n == "x" || strings.HasPrefix(n, "x (") || strings.HasPrefix(n, "x/") {
		return "twitter"
	}
	return ""
}

// Wait gives the accounts when the person has answered; ready is false when ctx ends first.
func (im *Importer) Wait(ctx context.Context, id string) (accounts []Account, ready bool, err error) {
	im.mu.Lock()
	r := im.cur
	im.mu.Unlock()
	if r == nil || r.id != id {
		return nil, false, ErrNoImport
	}
	select {
	case <-r.done:
		return r.accounts, true, r.err
	case <-ctx.Done():
		return nil, false, nil
	}
}

// Cancel stops waiting for the person and forgets what was read.
func (im *Importer) Cancel(id string) {
	im.mu.Lock()
	defer im.mu.Unlock()
	if im.cur != nil && im.cur.id == id {
		im.cur.stop()
		im.cur = nil
	}
}
