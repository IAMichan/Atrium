// Package sync is the client side of Atrium sync: it keeps one device's
// settings, labels, pins and the like in step with the other devices of the
// same account, through a server that only ever sees sealed records.
package sync

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"strings"
	"sync/atomic"
	"time"

	"github.com/IAMichan/atrium/core/internal/infarisauth"
	"github.com/IAMichan/atrium/core/internal/sync/proto"
)

// APIError is an answer of the server that says no.
type APIError struct {
	Status  int
	Code    string
	Message string
}

func (e *APIError) Error() string { return e.Message }

// ErrInsecure is returned for a plain http address that is not this computer.
var ErrInsecure = errors.New("Use an https address. Plain http is only allowed for this computer (localhost).")

// NormalizeServer turns what a person typed into a base URL. Without a scheme
// https is assumed, except for localhost. Plain http is refused for any other host.
func NormalizeServer(raw string) (string, error) {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return "", errors.New("Enter the address of your sync server")
	}
	if !strings.Contains(raw, "://") {
		host := raw
		if h, _, err := net.SplitHostPort(raw); err == nil {
			host = h
		}
		if isLoopback(host) {
			raw = "http://" + raw
		} else {
			raw = "https://" + raw
		}
	}
	u, err := url.Parse(raw)
	if err != nil || u.Host == "" || (u.Scheme != "http" && u.Scheme != "https") {
		return "", errors.New("That does not look like a server address")
	}
	if u.Scheme == "http" && !isLoopback(u.Hostname()) {
		return "", ErrInsecure
	}
	return strings.TrimRight(u.Scheme+"://"+u.Host+u.Path, "/"), nil
}

func isLoopback(host string) bool {
	if host == "localhost" {
		return true
	}
	ip := net.ParseIP(host)
	return ip != nil && ip.IsLoopback()
}

type server struct {
	base  string
	token string
	// identity is the Infaris Auth token for the calls before there is a session.
	identity string
	hc       *http.Client
	// skew, when set, learns how far this computer's clock is from the server's.
	skew *atomic.Int64
	now  func() time.Time // the device clock the skew is measured against
}

func newServer(base, token string) *server {
	return &server{base: base, token: token, hc: &http.Client{Timeout: 40 * time.Second, CheckRedirect: infarisauth.SameHost}}
}

func (s *server) do(ctx context.Context, method, path string, in, out any, hdr ...string) error {
	var body io.Reader
	if in != nil {
		b, err := json.Marshal(in)
		if err != nil {
			return err
		}
		body = bytes.NewReader(b)
	}
	req, err := http.NewRequestWithContext(ctx, method, s.base+path, body)
	if err != nil {
		return err
	}
	if in != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	if s.token != "" {
		req.Header.Set("Authorization", "Bearer "+s.token)
	}
	if s.identity != "" {
		req.Header.Set(proto.IdentityHeader, s.identity)
	}
	for i := 0; i+1 < len(hdr); i += 2 {
		req.Header.Set(hdr[i], hdr[i+1])
	}
	resp, err := s.hc.Do(req)
	if err != nil {
		return &netError{err}
	}
	defer resp.Body.Close()
	if s.skew != nil {
		if d, derr := http.ParseTime(resp.Header.Get("Date")); derr == nil {
			now := time.Now
			if s.now != nil {
				now = s.now
			}
			s.skew.Store(int64(clampSkew(d.Sub(now()))))
		}
	}
	data, err := io.ReadAll(io.LimitReader(resp.Body, 32<<20))
	if err != nil {
		return &netError{err}
	}
	if resp.StatusCode >= 300 {
		var pe proto.Error
		_ = json.Unmarshal(data, &pe)
		if pe.Message == "" {
			pe.Message = fmt.Sprintf("The server answered %d", resp.StatusCode)
		}
		return &APIError{Status: resp.StatusCode, Code: pe.Code, Message: pe.Message}
	}
	if out != nil && len(data) > 0 {
		return json.Unmarshal(data, out)
	}
	return nil
}

// netError means the server could not be reached: the app is offline, not broken.
type netError struct{ err error }

func (e *netError) Error() string { return "Cannot reach the sync server" }
func (e *netError) Unwrap() error { return e.err }

func isOffline(err error) bool {
	var ne *netError
	return errors.As(err, &ne)
}

func isCode(err error, code string) bool {
	var ae *APIError
	return errors.As(err, &ae) && ae.Code == code
}

// maxSkew is the largest clock difference that is corrected (a dead clock
// battery gives a date years back). The Date header
// has a resolution of a second, so small differences are left alone.
const maxSkew = 10 * 365 * 24 * time.Hour

func clampSkew(d time.Duration) time.Duration {
	if d > -3*time.Second && d < 3*time.Second {
		return 0
	}
	return max(-maxSkew, min(maxSkew, d))
}
