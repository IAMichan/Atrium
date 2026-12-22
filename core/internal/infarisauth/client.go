// Package infarisauth talks to an Infaris Auth project (sign-in with a code by
// email, part of Hosting by Infaris). The core uses Client to get a person an
// identity token; the sync server uses Verifier to check one.
package infarisauth

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"time"
)

var projectURL = regexp.MustCompile(`/auth/v1/(ap_[a-z0-9]{20})$`)

// Project splits a project URL into its clean form and its ref. Plain http is only
// accepted for this computer.
func Project(raw string) (base, ref string, err error) {
	base = strings.TrimRight(strings.TrimSpace(raw), "/")
	u, perr := url.Parse(base)
	m := projectURL.FindStringSubmatch(base)
	if perr != nil || m == nil || u.Host == "" || u.RawQuery != "" || u.User != nil {
		return "", "", errors.New("not an Infaris Auth url: expected https://.../auth/v1/ap_...")
	}
	ip := net.ParseIP(u.Hostname())
	local := u.Hostname() == "localhost" || (ip != nil && ip.IsLoopback())
	if u.Scheme != "https" && (u.Scheme != "http" || !local) {
		return "", "", errors.New("the Infaris Auth url must start with https://")
	}
	return base, m[1], nil
}

// Error is an answer of Infaris Auth that says no.
type Error struct {
	Status  int
	Code    string
	Message string
}

func (e *Error) Error() string { return e.Message }

// ErrUnreachable means there was no usable answer at all.
var ErrUnreachable = errors.New("cannot reach the sign-in service")

// ErrSecondFactor is returned when the project wants a second step after the code.
var ErrSecondFactor = errors.New("this account asks for a second step, which Atrium cannot do yet")

// Client signs one person in at one project.
type Client struct {
	base, key string
	hc        *http.Client
}

// NewClient checks the project URL. key is the publishable key.
func NewClient(projectURL, key string) (*Client, error) {
	base, _, err := Project(projectURL)
	if err != nil {
		return nil, err
	}
	return &Client{base: base, key: key, hc: &http.Client{Timeout: 20 * time.Second, CheckRedirect: SameHost}}, nil
}

// SameHost is a CheckRedirect that stays on the host that was asked. Otherwise a server
// could send the core, and the token it carries, to any address this computer can reach.
func SameHost(req *http.Request, via []*http.Request) error {
	if first := via[0].URL; req.URL.Host != first.Host || req.URL.Scheme != first.Scheme || len(via) >= 5 {
		return http.ErrUseLastResponse
	}
	return nil
}

// Settings are the public settings of a project.
type Settings struct {
	CodeLength    int  `json:"codeLength"`
	AllowSignups  bool `json:"allowSignups"`
	BotProtection bool `json:"botProtection"`
}

func (c *Client) Settings(ctx context.Context) (Settings, error) {
	var s Settings
	err := c.do(ctx, "GET", "/settings", "", nil, &s)
	return s, err
}

// Flow is one sign-in that was started: the code in the mail only works together
// with its secret, which never leaves this process before the code is typed.
type Flow struct {
	Email      string
	CodeLength int
	ExpiresIn  int
	verifier   string
}

// SendCode mails a code to email.
func (c *Client) SendCode(ctx context.Context, email, language string) (*Flow, error) {
	set, err := c.Settings(ctx)
	if err != nil {
		return nil, err
	}
	body := map[string]any{"email": email, "language": language, "flow_challenge_method": "S256"}
	if set.BotProtection {
		var ch challenge
		if err = c.do(ctx, "GET", "/challenge", "", nil, &ch); err != nil {
			return nil, err
		}
		if body["altcha"], err = solve(ctx, ch); err != nil {
			return nil, err
		}
	}
	secret := make([]byte, 32)
	_, _ = rand.Read(secret)
	f := &Flow{Email: email, verifier: base64.RawURLEncoding.EncodeToString(secret)}
	sum := sha256.Sum256([]byte(f.verifier))
	body["flow_challenge"] = base64.RawURLEncoding.EncodeToString(sum[:])
	var out struct {
		CodeLength int `json:"code_length"`
		ExpiresIn  int `json:"expires_in"`
	}
	if err = c.do(ctx, "POST", "/otp", "", body, &out); err != nil {
		return nil, err
	}
	f.CodeLength, f.ExpiresIn = out.CodeLength, out.ExpiresIn
	return f, nil
}

// Verify trades the code for an access token.
func (c *Client) Verify(ctx context.Context, f *Flow, code string) (string, error) {
	var out struct {
		AccessToken string `json:"access_token"`
		MFA         bool   `json:"mfa_required"`
	}
	err := c.do(ctx, "POST", "/verify", "", map[string]any{"email": f.Email, "code": code, "flow_verifier": f.verifier, "type": "email"}, &out)
	switch {
	case err != nil:
		return "", err
	case out.MFA:
		return "", ErrSecondFactor
	case out.AccessToken == "":
		return "", ErrUnreachable
	}
	return out.AccessToken, nil
}

// SignOut ends the session behind token. Atrium only needs it for a moment.
func (c *Client) SignOut(ctx context.Context, token string) error {
	return c.do(ctx, "POST", "/logout?scope=local", token, nil, nil)
}

func (c *Client) do(ctx context.Context, method, path, token string, in, out any) error {
	var body io.Reader
	if in != nil {
		b, err := json.Marshal(in)
		if err != nil {
			return err
		}
		body = bytes.NewReader(b)
	}
	req, err := http.NewRequestWithContext(ctx, method, c.base+path, body)
	if err != nil {
		return err
	}
	req.Header.Set("apikey", c.key)
	if in != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	resp, err := c.hc.Do(req)
	if err != nil {
		return fmt.Errorf("%w: %w", ErrUnreachable, err)
	}
	defer resp.Body.Close()
	data, err := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if err != nil {
		return fmt.Errorf("%w: %w", ErrUnreachable, err)
	}
	if resp.StatusCode >= 300 {
		var e struct {
			Error struct{ Code, Message string } `json:"error"`
		}
		_ = json.Unmarshal(data, &e)
		if e.Error.Message == "" {
			e.Error.Message = "The sign-in service answered " + strconv.Itoa(resp.StatusCode)
		}
		return &Error{Status: resp.StatusCode, Code: e.Error.Code, Message: e.Error.Message}
	}
	if out != nil && json.Unmarshal(data, out) != nil {
		return ErrUnreachable
	}
	return nil
}

// challenge is the proof of work that keeps bots from sending mail.
type challenge struct {
	Algorithm string `json:"algorithm"`
	Challenge string `json:"challenge"`
	MaxNumber int    `json:"maxnumber"`
	Salt      string `json:"salt"`
	Signature string `json:"signature"`
}

// maxWork is the most work a server may ask for: a second or two on a slow laptop.
const maxWork = 5_000_000

func solve(ctx context.Context, ch challenge) (string, error) {
	want, err := hex.DecodeString(ch.Challenge)
	if err != nil || ch.Algorithm != "SHA-256" || len(want) != sha256.Size || ch.MaxNumber > maxWork {
		return "", errors.New("the sign-in service asked for a check Atrium does not know")
	}
	buf := []byte(ch.Salt)
	for n := 0; n <= ch.MaxNumber; n++ {
		if n%10000 == 0 && ctx.Err() != nil {
			return "", ctx.Err()
		}
		if sum := sha256.Sum256(strconv.AppendInt(buf, int64(n), 10)); bytes.Equal(sum[:], want) {
			b, _ := json.Marshal(map[string]any{"algorithm": ch.Algorithm, "challenge": ch.Challenge, "number": n, "salt": ch.Salt, "signature": ch.Signature})
			return base64.StdEncoding.EncodeToString(b), nil
		}
	}
	return "", errors.New("the check of the sign-in service has no answer")
}
