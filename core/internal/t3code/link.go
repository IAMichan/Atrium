package t3code

import (
	"bytes"
	"context"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math/big"
	"net"
	"net/http"
	"net/netip"
	"net/url"
	"strings"
	"sync"
	"time"

	"github.com/coder/websocket"

	"github.com/IAMichan/atrium/core/internal/mail"
)

const (
	scopeRead    = "orchestration:read"
	scopeControl = "orchestration:operate"

	grantExchange = "urn:ietf:params:oauth:grant-type:token-exchange"
	typeAccess    = "urn:ietf:params:oauth:token-type:access_token"
	typePairing   = "urn:t3:params:oauth:token-type:environment-bootstrap"

	requestTimeout = 60 * time.Second
	maxAnswer      = 64 << 20
	renewBefore    = 10 * time.Minute
)

var (
	errSignedOut = errors.New("T3 Code no longer accepts this sign-in")
	errGone      = errors.New("the connection with T3 Code was lost")
)

// credentials are kept with the account. The key never leaves Atrium: T3 Code only accepts the token
// together with a proof that was signed with it, so a token that leaks is of no use by itself.
type credentials struct {
	Address string    `json:"address"`
	Key     string    `json:"key"`
	Token   string    `json:"token"`
	Expires time.Time `json:"expires"`
	Scopes  string    `json:"scopes"`
}

func newKey() (string, error) {
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		return "", err
	}
	raw, err := key.Bytes()
	if err != nil {
		return "", err
	}
	return base64.RawURLEncoding.EncodeToString(raw), nil
}

func b64(b []byte) string { return base64.RawURLEncoding.EncodeToString(b) }

// proof makes a DPoP proof (RFC 9449) for one request. bound is the token or ticket that goes with it.
func proof(key, method, address, bound string) (string, error) {
	raw, err := base64.RawURLEncoding.DecodeString(key)
	if err != nil {
		return "", err
	}
	priv, err := ecdsa.ParseRawPrivateKey(elliptic.P256(), raw)
	if err != nil {
		return "", err
	}
	pub, err := priv.PublicKey.Bytes() // 4, x, y
	if err != nil {
		return "", err
	}
	u, err := url.Parse(address)
	if err != nil {
		return "", err
	}
	u.RawQuery, u.Fragment = "", ""
	header, _ := json.Marshal(map[string]any{
		"typ": "dpop+jwt", "alg": "ES256",
		"jwk": map[string]string{"kty": "EC", "crv": "P-256", "x": b64(pub[1:33]), "y": b64(pub[33:])},
	})
	claims := map[string]any{"htm": method, "htu": u.String(), "jti": randomID(), "iat": time.Now().Unix()}
	if bound != "" {
		sum := sha256.Sum256([]byte(bound))
		claims["ath"] = b64(sum[:])
	}
	payload, _ := json.Marshal(claims)
	signed := b64(header) + "." + b64(payload)
	sum := sha256.Sum256([]byte(signed))
	r, s, err := ecdsa.Sign(rand.Reader, priv, sum[:])
	if err != nil {
		return "", err
	}
	// T3 Code only takes the lower of the two values that s can have.
	if n := elliptic.P256().Params().N; s.Cmp(new(big.Int).Rsh(n, 1)) > 0 {
		s.Sub(n, s)
	}
	sig := make([]byte, 64)
	r.FillBytes(sig[:32])
	s.FillBytes(sig[32:])
	return signed + "." + b64(sig), nil
}

func randomID() string {
	b := make([]byte, 16)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}

// --- addresses --------------------------------------------------------------------

// checkAddress says why an address cannot be used. On a server only the internet is open, because
// whoever adds an account there must not reach the network of the server.
func checkAddress(u *url.URL, server bool) error {
	if server {
		if err := mail.PublicAddress(u); err != nil {
			return errors.New("this Atrium runs in the cloud, so it needs the address of T3 Connect or another https address on the internet")
		}
		return nil
	}
	if u.Host == "" || u.User != nil || u.Scheme != "https" && (u.Scheme != "http" || !near(u.Hostname())) {
		return errors.New("use an https address, or http for a computer in your own network")
	}
	return nil
}

// near says whether a host is this computer or in the own network, where T3 Code has no certificate.
func near(host string) bool {
	if host == "localhost" || strings.HasSuffix(host, ".local") {
		return true
	}
	ip, err := netip.ParseAddr(host)
	tailscale := netip.MustParsePrefix("100.64.0.0/10")
	return err == nil && (ip.IsLoopback() || ip.IsPrivate() || ip.IsLinkLocalUnicast() || tailscale.Contains(ip.Unmap()))
}

func httpClient(server bool) *http.Client {
	if server {
		return mail.PublicClient()
	}
	return &http.Client{CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
}

// --- requests ---------------------------------------------------------------------

// link talks to one T3 Code. It renews the token by itself.
type link struct {
	client *http.Client
	server bool
	save   func(credentials) error

	mu   sync.Mutex // held while renewing
	cred credentials
}

func (l *link) credentials() credentials {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.cred
}

type answerError struct {
	status int
	text   string
}

func (e *answerError) Error() string { return e.text }

// send makes one request and reads the answer.
func (l *link) send(req *http.Request, out any) error {
	if err := checkAddress(req.URL, l.server); err != nil {
		return err
	}
	req.Header.Set("x-t3-orchestration-protocol", fmt.Sprint(protocolVersion))
	req.Header.Set("Accept", "application/json")
	res, err := l.client.Do(req)
	if err != nil {
		return noAnswer(err)
	}
	defer func() { _ = res.Body.Close() }()
	raw, err := io.ReadAll(io.LimitReader(res.Body, maxAnswer))
	if err != nil {
		return noAnswer(err)
	}
	if res.StatusCode >= 300 {
		var e struct {
			Message     string `json:"message"`
			Description string `json:"error_description"`
		}
		_ = json.Unmarshal(raw, &e)
		text := firstOf(e.Message, e.Description, "T3 Code answered "+res.Status)
		return &answerError{res.StatusCode, clip(text, 300)}
	}
	if out == nil {
		return nil
	}
	if json.Unmarshal(raw, out) != nil {
		return errors.New("this version of T3 Code gives an answer that Atrium does not know. Update both")
	}
	return nil
}

// noAnswer leaves the address out of the error, because it can have a ticket in it.
func noAnswer(err error) error {
	var u *url.Error
	if errors.As(err, &u) {
		err = u.Err
	}
	var op *net.OpError
	if errors.As(err, &op) || errors.Is(err, context.DeadlineExceeded) {
		return errors.New("T3 Code does not answer. Is that computer on, with T3 Code open?")
	}
	return err
}

func firstOf(list ...string) string {
	for _, s := range list {
		if s != "" {
			return s
		}
	}
	return ""
}

func clip(s string, n int) string {
	if r := []rune(s); len(r) > n {
		return string(r[:n]) + "…"
	}
	return s
}

func (l *link) environment(ctx context.Context) (environment, error) {
	var out environment
	ctx, cancel := context.WithTimeout(ctx, requestTimeout)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, l.cred.Address+"/.well-known/t3/environment", http.NoBody)
	if err != nil {
		return out, err
	}
	if err = l.send(req, &out); err == nil && out.ID == "" {
		err = errors.New("there is no T3 Code at this address")
	}
	if err == nil && out.Protocol != 0 && out.Protocol != protocolVersion {
		err = errors.New("this version of T3 Code speaks another protocol than Atrium. Update both")
	}
	return out, err
}

// exchange gets a token for a pairing code, or a new one for the token that is there.
func (l *link) exchange(ctx context.Context, subject, kind string) error {
	form := url.Values{
		"grant_type": {grantExchange}, "subject_token": {subject}, "subject_token_type": {kind},
		"requested_token_type": {typeAccess}, "scope": {l.cred.Scopes},
		"client_label": {"Atrium"}, "client_device_type": {"desktop"},
	}
	ctx, cancel := context.WithTimeout(ctx, requestTimeout)
	defer cancel()
	address := l.cred.Address + "/oauth/token"
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, address, strings.NewReader(form.Encode()))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	p, err := proof(l.cred.Key, http.MethodPost, address, "")
	if err != nil {
		return err
	}
	req.Header.Set("DPoP", p)
	var out struct {
		Token   string `json:"access_token"`
		Type    string `json:"token_type"`
		Expires int64  `json:"expires_in"`
		Scope   string `json:"scope"`
	}
	if err = l.send(req, &out); err != nil {
		var a *answerError
		if errors.As(err, &a) && a.status >= 400 && a.status < 500 && a.status != http.StatusTooManyRequests {
			return fmt.Errorf("%w (%s)", errSignedOut, a.text)
		}
		return err
	}
	if out.Token == "" || !strings.EqualFold(out.Type, "DPoP") {
		return errors.New("this version of T3 Code gives another kind of sign-in than Atrium needs. Update T3 Code")
	}
	next := l.cred
	next.Token, next.Expires = out.Token, time.Now().Add(time.Duration(out.Expires)*time.Second)
	if out.Scope != "" {
		next.Scopes = out.Scope
	}
	if l.save != nil {
		if err = l.save(next); err != nil {
			return err
		}
	}
	l.cred = next
	return nil
}

// token gives a token that is good for a while. used is one that was just refused.
func (l *link) token(ctx context.Context, used string) (string, error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.cred.Token != used && time.Until(l.cred.Expires) > renewBefore {
		return l.cred.Token, nil
	}
	err := l.exchange(ctx, l.cred.Token, typeAccess)
	return l.cred.Token, err
}

// call makes a request with the token, and once more with a new token when it is refused.
func (l *link) call(ctx context.Context, method, path string, body, out any) error {
	ctx, cancel := context.WithTimeout(ctx, requestTimeout)
	defer cancel()
	refused := ""
	for {
		token, err := l.token(ctx, refused)
		if err != nil {
			return err
		}
		address := l.credentials().Address + path
		var content io.Reader = http.NoBody
		if body != nil {
			raw, err := json.Marshal(body)
			if err != nil {
				return err
			}
			content = bytes.NewReader(raw)
		}
		req, err := http.NewRequestWithContext(ctx, method, address, content)
		if err != nil {
			return err
		}
		if body != nil {
			req.Header.Set("Content-Type", "application/json")
		}
		p, err := proof(l.credentials().Key, method, address, token)
		if err != nil {
			return err
		}
		req.Header.Set("Authorization", "DPoP "+token)
		req.Header.Set("DPoP", p)
		err = l.send(req, out)
		var a *answerError
		if errors.As(err, &a) && a.status == http.StatusUnauthorized {
			if refused == "" {
				refused = token
				continue
			}
			return errSignedOut
		}
		return err
	}
}

// --- the live connection ------------------------------------------------------------

// wire is one WebSocket with calls and streams on it, as Effect RPC writes them in JSON.
type wire struct {
	conn *websocket.Conn
	ctx  context.Context
	stop context.CancelFunc

	mu   sync.Mutex
	next int
	open map[string]chan frame
}

type frame struct {
	Tag    string            `json:"_tag"`
	ID     string            `json:"requestId"`
	Values []json.RawMessage `json:"values"`
	Exit   *struct {
		Tag   string          `json:"_tag"`
		Value json.RawMessage `json:"value"`
		Cause json.RawMessage `json:"cause"`
	} `json:"exit"`
}

func (l *link) dial(ctx context.Context) (*wire, error) {
	var ticket struct {
		Ticket string `json:"ticket"`
	}
	err := l.call(ctx, http.MethodPost, "/api/auth/websocket-ticket/rpc", nil, &ticket)
	var a *answerError
	if errors.As(err, &a) && a.status == http.StatusNotFound { // an older T3 Code
		err = l.call(ctx, http.MethodPost, "/api/auth/websocket-ticket", nil, &ticket)
	}
	if err != nil {
		return nil, err
	}
	cred := l.credentials()
	p, err := proof(cred.Key, http.MethodGet, cred.Address+"/ws", ticket.Ticket)
	if err != nil {
		return nil, err
	}
	q := url.Values{"orchestrationProtocol": {fmt.Sprint(protocolVersion)}, "wsTicket": {ticket.Ticket}, "dpop": {p}}
	dctx, done := context.WithTimeout(ctx, requestTimeout)
	defer done()
	conn, res, err := websocket.Dial(dctx, cred.Address+"/ws?"+q.Encode(), &websocket.DialOptions{HTTPClient: l.client})
	if err != nil {
		if res != nil && res.StatusCode >= 300 {
			return nil, fmt.Errorf("T3 Code did not open a connection: %s", res.Status)
		}
		return nil, errors.New("T3 Code does not answer")
	}
	conn.SetReadLimit(maxAnswer)
	w := &wire{conn: conn, open: map[string]chan frame{}}
	w.ctx, w.stop = context.WithCancel(ctx)
	go w.read()
	go w.beat()
	return w, nil
}

func (w *wire) close() {
	w.stop()
	_ = w.conn.CloseNow()
}

func (w *wire) read() {
	defer w.close()
	for {
		_, raw, err := w.conn.Read(w.ctx)
		if err != nil {
			return
		}
		var frames []frame
		if raw = bytes.TrimSpace(raw); len(raw) > 0 && raw[0] == '[' {
			err = json.Unmarshal(raw, &frames)
		} else {
			var one frame
			err = json.Unmarshal(raw, &one)
			frames = []frame{one}
		}
		if err != nil {
			continue // a line that is no message
		}
		for _, f := range frames {
			switch f.Tag {
			case "Ping":
				_ = w.write(map[string]string{"_tag": "Pong"})
			case "Defect", "ClientProtocolError":
				return
			case "Chunk", "Exit":
				w.mu.Lock()
				to := w.open[f.ID]
				w.mu.Unlock()
				if to == nil {
					continue
				}
				select {
				case to <- f:
				case <-w.ctx.Done():
					return
				}
			}
		}
	}
}

// beat keeps the connection open, and notices when the other side is gone.
func (w *wire) beat() {
	t := time.NewTicker(25 * time.Second)
	defer t.Stop()
	for {
		select {
		case <-w.ctx.Done():
			return
		case <-t.C:
			ctx, cancel := context.WithTimeout(w.ctx, 20*time.Second)
			err := w.conn.Ping(ctx)
			cancel()
			if err != nil {
				w.close()
				return
			}
			_ = w.write(map[string]string{"_tag": "Ping"})
		}
	}
}

func (w *wire) write(v any) error {
	raw, err := json.Marshal(v)
	if err != nil {
		return err
	}
	ctx, cancel := context.WithTimeout(w.ctx, 30*time.Second)
	defer cancel()
	if w.conn.Write(ctx, websocket.MessageText, raw) != nil {
		return errGone
	}
	return nil
}

// stream asks something and passes on every part of the answer, until it ends or ctx does.
func (w *wire) stream(ctx context.Context, method string, payload any, each func(json.RawMessage) error) (json.RawMessage, error) {
	// T3 Code sends the next part after the one before was confirmed, so this never fills up.
	in := make(chan frame, 8)
	w.mu.Lock()
	w.next++
	id := fmt.Sprint(w.next)
	w.open[id] = in
	w.mu.Unlock()
	ended := false
	defer func() {
		w.mu.Lock()
		delete(w.open, id)
		w.mu.Unlock()
		if !ended && w.ctx.Err() == nil {
			_ = w.write(map[string]string{"_tag": "Interrupt", "requestId": id})
		}
		for len(in) > 0 {
			<-in
		}
	}()
	if err := w.write(map[string]any{"_tag": "Request", "id": id, "tag": method, "payload": payload, "headers": []any{}}); err != nil {
		return nil, err
	}
	for {
		select {
		case <-ctx.Done():
			return nil, ctx.Err()
		case <-w.ctx.Done():
			return nil, errGone
		case f := <-in:
			if f.Tag == "Chunk" {
				for _, v := range f.Values {
					if each == nil {
						continue
					}
					if err := each(v); err != nil {
						return nil, err
					}
				}
				if err := w.write(map[string]string{"_tag": "Ack", "requestId": id}); err != nil {
					return nil, err
				}
				continue
			}
			ended = true
			if f.Exit == nil {
				return nil, errGone
			}
			if f.Exit.Tag != "Success" {
				return nil, causeError(f.Exit.Cause)
			}
			return f.Exit.Value, nil
		}
	}
}

// ask is a call with one answer.
func (w *wire) ask(ctx context.Context, method string, payload, out any) error {
	ctx, cancel := context.WithTimeout(ctx, requestTimeout)
	defer cancel()
	raw, err := w.stream(ctx, method, payload, nil)
	if errors.Is(err, context.DeadlineExceeded) {
		return errors.New("T3 Code did not answer in time")
	}
	if err != nil || out == nil {
		return err
	}
	return json.Unmarshal(raw, out)
}

// refusal is what T3 Code itself says about why something cannot be done.
type refusal struct{ text string }

func (r *refusal) Error() string { return r.text }

func causeError(raw json.RawMessage) error {
	type failure struct {
		Error struct {
			Message string `json:"message"`
			Detail  string `json:"detail"`
		} `json:"error"`
	}
	var list []failure
	if json.Unmarshal(raw, &list) != nil {
		var one failure
		_ = json.Unmarshal(raw, &one)
		list = []failure{one}
	}
	for _, f := range list {
		if text := firstOf(f.Error.Detail, f.Error.Message); text != "" {
			return &refusal{clip(text, 300)}
		}
	}
	return &refusal{"T3 Code could not do this"}
}
