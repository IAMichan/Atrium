package main

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	gosync "sync"
	"time"

	"github.com/rs/zerolog"
	"golang.org/x/time/rate"

	"github.com/IAMichan/atrium/core/internal/sync"
	"github.com/IAMichan/atrium/core/internal/sync/proto"
)

// Atrium in the cloud (docs/cloud.md): one service that runs an always-on Atrium for every account
// that asks for it. Each one is a process of its own (atriumd serve) with a folder of its own, so
// the chats of two people are never in the same program or database.
//
//	accounts/<id>/         the data folder of one account
//	accounts/<id>.stopped  it was signed out; removed after keepStopped
//	accounts/<id>.erase    it was turned off; being removed

const (
	// exitSignedOut is how atriumd serve says that starting it again is of no use.
	exitSignedOut = 3
	// keepStopped is how long the chats of an account that was signed out stay, so that a new key
	// or a mistake does not cost them.
	keepStopped     = 30 * 24 * time.Hour
	defaultCloudMax = 25
	stopTime        = 20 * time.Second
	eraseTime       = 3 * time.Minute
)

type cloudServer struct {
	log    zerolog.Logger
	dir    string // of the accounts
	server string // the sync server; accounts of other ones are refused
	max    int
	limit  *rate.Limiter
	ctx    context.Context
	work   gosync.WaitGroup

	mu       gosync.Mutex
	accounts map[string]*cloudAccount
}

// cloudAccount is one always-on Atrium. mu is held while it is turned on or off.
type cloudAccount struct {
	mu   gosync.Mutex
	stop context.CancelFunc
	done chan struct{}
}

func runCloud(ctx context.Context, o options, _ console) error {
	level, err := zerolog.ParseLevel(o.logLevel)
	if err != nil {
		return err
	}
	log := zerolog.New(zerolog.ConsoleWriter{Out: os.Stderr, TimeFormat: time.DateTime, NoColor: true}).Level(level).With().Timestamp().Logger()
	server, err := sync.NormalizeServer(os.Getenv("ATRIUM_CLOUD_SYNC"))
	if err != nil {
		return fmt.Errorf("ATRIUM_CLOUD_SYNC must be the address of the sync server: %w", err)
	}
	most := defaultCloudMax
	if v := os.Getenv("ATRIUM_CLOUD_MAX"); v != "" {
		if most, err = strconv.Atoi(v); err != nil || most < 0 {
			return errors.New("ATRIUM_CLOUD_MAX is not a number")
		}
	}
	c, err := newCloud(ctx, log, filepath.Join(o.dataDir, "accounts"), server, most)
	if err != nil {
		return err
	}
	hs := &http.Server{Addr: cloudAddr(), Handler: c.handler(), ReadHeaderTimeout: 10 * time.Second, ReadTimeout: 30 * time.Second, IdleTimeout: 2 * time.Minute}
	failed := make(chan error, 1)
	go func() { failed <- hs.ListenAndServe() }()
	log.Info().Str("addr", hs.Addr).Str("sync", server).Int("max", most).Msg("Atrium in the cloud is on")
	select {
	case err = <-failed:
	case <-ctx.Done():
		err = nil
	}
	sctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	_ = hs.Shutdown(sctx)
	c.close()
	return err
}

func cloudAddr() string {
	if p := os.Getenv("PORT"); p != "" {
		return "0.0.0.0:" + p
	}
	return "0.0.0.0:8080"
}

func checkCloud() error {
	_, port, _ := strings.Cut(cloudAddr(), ":")
	hc := http.Client{Timeout: 3 * time.Second}
	resp, err := hc.Get("http://127.0.0.1:" + port + "/healthz")
	if err != nil {
		return err
	}
	_ = resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return errors.New(resp.Status)
	}
	return nil
}

// newCloud goes on with what was there: it starts every account and finishes what was being removed.
func newCloud(ctx context.Context, log zerolog.Logger, dir, server string, most int) (*cloudServer, error) {
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return nil, err
	}
	c := &cloudServer{log: log, dir: dir, server: server, max: most, limit: rate.NewLimiter(5, 30), ctx: ctx, accounts: map[string]*cloudAccount{}}
	ids, err := c.ids()
	if err != nil {
		return nil, err
	}
	for _, id := range ids {
		a := c.account(id)
		switch {
		case c.marked(id, "erase"):
			c.erase(id, a)
		case !c.marked(id, "stopped"):
			c.start(id, a)
		}
	}
	c.work.Go(c.sweep)
	return c, nil
}

// close waits until every account has put its data away; ctx has ended by then.
func (c *cloudServer) close() { c.work.Wait() }

// cloudID names the folder. The id of an account comes from outside, so it is not used as a path.
func cloudID(userID string) string {
	h := sha256.Sum256([]byte(userID))
	return hex.EncodeToString(h[:16])
}

func (c *cloudServer) path(id string) string { return filepath.Join(c.dir, id) }

func (c *cloudServer) marked(id, mark string) bool {
	_, err := os.Stat(c.path(id) + "." + mark)
	return err == nil
}

func (c *cloudServer) mark(id, mark string) error {
	return os.WriteFile(c.path(id)+"."+mark, nil, 0o600)
}

func (c *cloudServer) unmark(id, mark string) {
	if err := os.Remove(c.path(id) + "." + mark); err != nil && !errors.Is(err, os.ErrNotExist) {
		c.log.Error().Err(err).Str("account", id).Msg("Could not remove a mark")
	}
}

// ids are the accounts that have a folder, or one that is not completely gone yet.
func (c *cloudServer) ids() ([]string, error) {
	entries, err := os.ReadDir(c.dir)
	if err != nil {
		return nil, err
	}
	var out []string
	for _, e := range entries {
		if e.IsDir() {
			out = append(out, e.Name())
		} else if id, ok := strings.CutSuffix(e.Name(), ".erase"); ok {
			if _, err = os.Stat(c.path(id)); err != nil {
				_ = os.Remove(filepath.Join(c.dir, e.Name()))
			}
		}
	}
	return out, nil
}

func (c *cloudServer) account(id string) *cloudAccount {
	c.mu.Lock()
	defer c.mu.Unlock()
	a := c.accounts[id]
	if a == nil {
		a = &cloudAccount{}
		c.accounts[id] = a
	}
	return a
}

func (c *cloudServer) state(id string) string {
	_, err := os.Stat(c.path(id))
	switch {
	case c.marked(id, "erase"):
		return proto.CloudDeleting
	case err != nil:
		return proto.CloudOff
	case c.marked(id, "stopped"):
		return proto.CloudStopped
	}
	return proto.CloudOn
}

// --- the processes -------------------------------------------------------------------------

// child runs this program again with other arguments. It ends when ctx does: closing its stdin asks
// it to stop, which works the same on every system and also when this program is gone.
func child(ctx context.Context, stdin string, args ...string) error {
	exe, err := os.Executable()
	if err != nil {
		return err
	}
	cmd := exec.Command(exe, args...) // #nosec G204 -- this program itself
	cmd.Stderr = os.Stderr
	in, err := cmd.StdinPipe()
	if err != nil {
		return err
	}
	if err = cmd.Start(); err != nil {
		return err
	}
	done := make(chan error, 1)
	_, _ = io.WriteString(in, stdin)
	go func() { done <- cmd.Wait() }()
	select {
	case err = <-done:
		return err
	case <-ctx.Done():
	}
	_ = in.Close()
	select {
	case err = <-done:
	case <-time.After(stopTime):
		_ = cmd.Process.Kill()
		err = <-done
	}
	return err
}

// start keeps the Atrium of an account running until it is stopped or was signed out.
func (c *cloudServer) start(id string, a *cloudAccount) {
	ctx, stop := context.WithCancel(c.ctx)
	done := make(chan struct{})
	a.stop, a.done = stop, done
	c.work.Go(func() {
		defer close(done)
		defer stop()
		for retry := time.Second; ; retry = min(retry*2, 5*time.Minute) {
			began := time.Now()
			err := child(ctx, "", "serve", "-with-parent", "-log-level", "warn", "-data-dir", c.path(id))
			if ctx.Err() != nil {
				return
			}
			var exit *exec.ExitError
			if errors.As(err, &exit) && exit.ExitCode() == exitSignedOut {
				c.log.Info().Str("account", id).Msg("Signed out of the account, so it stopped")
				if err = c.mark(id, "stopped"); err != nil {
					c.log.Error().Err(err).Str("account", id).Msg("Could not note that it stopped")
				}
				return
			}
			if time.Since(began) > 10*time.Minute {
				retry = time.Second
			}
			c.log.Warn().Err(err).Str("account", id).Dur("again_in", retry).Msg("It ended by itself; starting it again")
			select {
			case <-ctx.Done():
				return
			case <-time.After(retry):
			}
		}
	})
}

func (a *cloudAccount) halt() {
	if a.stop != nil {
		a.stop()
		<-a.done
		a.stop = nil
	}
}

// erase signs the networks out and removes the folder. The mark is there already, so this goes on
// after a restart. a.mu may be free: with the mark nothing else touches the folder.
func (c *cloudServer) erase(id string, a *cloudAccount) {
	c.work.Go(func() {
		a.mu.Lock()
		defer a.mu.Unlock()
		a.halt()
		if !c.marked(id, "erase") {
			return // done by another one
		}
		ctx, cancel := context.WithTimeout(c.ctx, eraseTime)
		err := child(ctx, "erase\n", "erase", "-data-dir", c.path(id))
		cancel()
		if c.ctx.Err() != nil {
			return // goes on at the next start
		}
		if err != nil {
			// The person wants it gone, so it goes, also when a network could not be told.
			c.log.Warn().Err(err).Str("account", id).Msg("Could not sign out of everything before removing it")
		}
		if err = os.RemoveAll(c.path(id)); err != nil {
			c.log.Error().Err(err).Str("account", id).Msg("Could not remove the data; trying again later")
			return
		}
		c.unmark(id, "stopped")
		c.unmark(id, "erase")
		c.log.Info().Str("account", id).Msg("Turned off and removed")
	})
}

// sweep removes what was signed out long ago, and tries again what could not be removed.
func (c *cloudServer) sweep() {
	t := time.NewTicker(time.Hour)
	defer t.Stop()
	for {
		c.sweepOnce(time.Now())
		select {
		case <-c.ctx.Done():
			return
		case <-t.C:
		}
	}
}

func (c *cloudServer) sweepOnce(now time.Time) {
	ids, err := c.ids()
	if err != nil {
		c.log.Error().Err(err).Msg("Could not list the accounts")
		return
	}
	for _, id := range ids {
		a := c.account(id)
		if !a.mu.TryLock() {
			continue // being turned on or off
		}
		again := c.marked(id, "erase")
		if st, err := os.Stat(c.path(id) + ".stopped"); err == nil && !again && now.Sub(st.ModTime()) > keepStopped {
			again = c.mark(id, "erase") == nil
		}
		a.mu.Unlock()
		if again {
			c.erase(id, a)
		}
	}
}

// --- the API ---------------------------------------------------------------------------------

type cloudError struct {
	status     int
	code, text string
}

func (e *cloudError) Error() string { return e.text }

func (c *cloudServer) handler() http.Handler {
	mux := http.NewServeMux()
	health := func(w http.ResponseWriter, _ *http.Request) { _, _ = io.WriteString(w, "ok\n") }
	mux.HandleFunc("GET /healthz", health)
	mux.HandleFunc("GET /{$}", health)
	mux.HandleFunc("GET /v1/cloud", c.route(c.status))
	mux.HandleFunc("PUT /v1/cloud", c.route(c.turnOn))
	mux.HandleFunc("DELETE /v1/cloud", c.route(c.turnOff))
	mux.HandleFunc("OPTIONS /v1/cloud", func(w http.ResponseWriter, _ *http.Request) {
		c.cors(w)
		w.Header().Set("Access-Control-Allow-Methods", "GET, PUT, DELETE")
		w.Header().Set("Access-Control-Allow-Headers", "Authorization, Content-Type")
		w.Header().Set("Access-Control-Max-Age", "600")
		w.WriteHeader(http.StatusNoContent)
	})
	return mux
}

// cors lets the page of the sync server in, and no other site.
func (c *cloudServer) cors(w http.ResponseWriter) {
	if u, err := url.Parse(c.server); err == nil {
		w.Header().Set("Access-Control-Allow-Origin", u.Scheme+"://"+u.Host)
	}
	w.Header().Set("Vary", "Origin")
}

func (c *cloudServer) route(h func(*http.Request, string) (proto.CloudStatus, error)) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		c.cors(w)
		w.Header().Set("Content-Type", "application/json")
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		token, _ := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
		var out proto.CloudStatus
		var err error
		switch {
		case token == "":
			err = &cloudError{http.StatusUnauthorized, "unauthorized", "Sign in again"}
		case !c.limit.Allow():
			err = &cloudError{http.StatusTooManyRequests, "rate_limited", "Too many requests. Try again in a minute."}
		default:
			r.Body = http.MaxBytesReader(w, r.Body, 4<<10)
			out, err = h(r, token)
		}
		if err == nil {
			_ = json.NewEncoder(w).Encode(out)
			return
		}
		ce := c.explain(err)
		w.WriteHeader(ce.status)
		_ = json.NewEncoder(w).Encode(proto.Error{Code: ce.code, Message: ce.text})
	}
}

func (c *cloudServer) explain(err error) *cloudError {
	var ce *cloudError
	var ae *sync.APIError
	switch {
	case errors.As(err, &ce):
		return ce
	case errors.Is(err, sync.ErrNotOwner):
		return &cloudError{http.StatusForbidden, "forbidden", err.Error()}
	case errors.As(err, &ae) && ae.Status < 500:
		return &cloudError{ae.Status, ae.Code, ae.Message}
	}
	c.log.Error().Err(err).Msg("A request failed")
	return &cloudError{http.StatusServiceUnavailable, "unavailable", "Atrium in the cloud cannot do this right now. Try again in a moment."}
}

func (c *cloudServer) report(id string) (proto.CloudStatus, error) {
	out := proto.CloudStatus{State: c.state(id)}
	switch out.State {
	case proto.CloudOff:
		ids, err := c.ids()
		if err != nil {
			return out, err
		}
		out.Full = len(ids) >= c.max
	case proto.CloudOn:
		device, err := sync.LoginDevice(filepath.Join(c.path(id), "sync"))
		if err != nil {
			return out, err
		}
		out.DeviceID = device
	}
	return out, nil
}

func (c *cloudServer) status(r *http.Request, token string) (proto.CloudStatus, error) {
	user, err := sync.CheckLogin(r.Context(), c.server, token, nil)
	if err != nil {
		return proto.CloudStatus{}, err
	}
	return c.report(cloudID(user))
}

func badCloudRequest() error {
	return &cloudError{http.StatusBadRequest, "bad_request", "Invalid request"}
}

func (c *cloudServer) turnOn(r *http.Request, token string) (proto.CloudStatus, error) {
	var in proto.CloudOnRequest
	none := proto.CloudStatus{}
	if json.NewDecoder(r.Body).Decode(&in) != nil || len(in.DataKey) != 32 || in.DeviceID == "" || len(in.DeviceID) > 64 || len(in.User) > 320 {
		return none, badCloudRequest()
	}
	user, err := sync.CheckLogin(r.Context(), c.server, token, in.DataKey)
	if err != nil {
		return none, err
	}
	id := cloudID(user)
	a := c.account(id)
	if !a.mu.TryLock() {
		return none, &cloudError{http.StatusConflict, "busy", "It is still being changed. Try again in a moment."}
	}
	defer a.mu.Unlock()
	switch now, err := c.report(id); {
	case err != nil && now.State != proto.CloudOn:
		return none, err
	case now.State == proto.CloudDeleting:
		return none, &cloudError{http.StatusConflict, "busy", "The chats of before are still being removed. Try again in a few minutes."}
	case now.Full:
		return none, &cloudError{http.StatusServiceUnavailable, "full", "Atrium in the cloud is full right now. Try again later."}
	}
	a.halt()
	dir := c.path(id)
	login := &sync.Credentials{Server: c.server, User: in.User, UserID: user, DeviceID: in.DeviceID, DeviceName: sync.CloudName, Token: token, DataKey: in.DataKey}
	old, err := signInFolder(dir, login)
	if err != nil {
		return none, err
	}
	if old != nil && old.Token != token {
		sync.EndSession(r.Context(), old)
	}
	c.unmark(id, "stopped")
	c.start(id, a)
	c.log.Info().Str("account", id).Msg("Turned on")
	return c.report(id)
}

func signInFolder(dir string, login *sync.Credentials) (*sync.WebLogin, error) {
	if err := os.MkdirAll(filepath.Join(dir, "sync"), 0o700); err != nil {
		return nil, err
	}
	if err := os.WriteFile(filepath.Join(dir, ownerFile), []byte(login.UserID+" "+login.Server+"\n"), 0o600); err != nil {
		return nil, err
	}
	return sync.SaveLogin(filepath.Join(dir, "sync"), login)
}

func (c *cloudServer) turnOff(r *http.Request, token string) (proto.CloudStatus, error) {
	var in proto.CloudOffRequest
	none := proto.CloudStatus{}
	if json.NewDecoder(r.Body).Decode(&in) != nil || len(in.DataKey) != 32 {
		return none, badCloudRequest()
	}
	user, err := sync.CheckLogin(r.Context(), c.server, token, in.DataKey)
	if err != nil {
		return none, err
	}
	id := cloudID(user)
	a := c.account(id)
	if a.mu.TryLock() {
		defer a.mu.Unlock()
		if c.state(id) != proto.CloudOff && !c.marked(id, "erase") {
			if err = c.mark(id, "erase"); err != nil {
				return none, err
			}
			c.erase(id, a)
		}
	} else if !c.marked(id, "erase") {
		return none, &cloudError{http.StatusConflict, "busy", "It is still being changed. Try again in a moment."}
	}
	return c.report(id)
}
