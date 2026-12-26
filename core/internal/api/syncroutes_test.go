package api_test

import (
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/rs/zerolog"

	"github.com/IAMichan/atrium/core/internal/api"
	"github.com/IAMichan/atrium/core/internal/model"
	"github.com/IAMichan/atrium/core/internal/sync"
	"github.com/IAMichan/atrium/core/internal/sync/crypt"
	"github.com/IAMichan/atrium/core/internal/syncserver"
)

func init() { crypt.LowerKDFFloorForTests(crypt.TestKDF()) } // cheap derivations in tests only

// serveSynced is an Atrium with the sample chats that can sign in to a sync server.
func serveSynced(t *testing.T, name string) *httptest.Server {
	t.Helper()
	kdf := crypt.TestKDF()
	var eng *sync.Engine
	srv := newDemo(t, nil, func(o *api.Options) {
		var err error
		eng, err = sync.New(sync.Options{Log: zerolog.Nop(), Store: o.Store, Hub: o.Hub, Dir: t.TempDir(), DeviceName: name, KDF: &kdf})
		if err != nil {
			t.Fatal(err)
		}
		o.Sync = eng
	})
	ts := httptest.NewServer(srv.Handler())
	t.Cleanup(func() { ts.Close(); _ = eng.Close() })
	return ts
}

func syncServer(t *testing.T) string {
	t.Helper()
	srv, err := syncserver.New(syncserver.Config{DataDir: t.TempDir(), Signup: syncserver.SignupOpen, Log: slog.New(slog.NewTextHandler(io.Discard, nil))})
	if err != nil {
		t.Fatal(err)
	}
	ts := httptest.NewServer(srv.Handler())
	t.Cleanup(func() { ts.Close(); _ = srv.Close() })
	return ts.URL
}

func networks(t *testing.T, ts *httptest.Server) (n int) {
	t.Helper()
	var list []model.Account
	if code := call(t, ts, "GET", "/v1/accounts", nil, &list); code != http.StatusOK {
		t.Fatalf("accounts: %d", code)
	}
	return len(list)
}

// Signing out leaves everything where it is, unless the person asked to clear this computer. The other
// computers keep theirs in both cases.
func TestSigningOutRemovesOnlyWhatWasAsked(t *testing.T) {
	t.Parallel()
	server := syncServer(t)
	home, work := serveSynced(t, "home"), serveSynced(t, "work")
	login := map[string]string{"server": server, "user": "alex", "password": "correct horse battery"}
	had := networks(t, home)
	if had == 0 || networks(t, work) != had {
		t.Fatal("setup: no networks")
	}
	if code := call(t, home, "POST", "/v1/sync/signup", login, nil); code != http.StatusOK {
		t.Fatalf("sign up: %d", code)
	}
	if code := call(t, work, "POST", "/v1/sync/signin", login, nil); code != http.StatusOK {
		t.Fatalf("sign in: %d", code)
	}
	call(t, home, "POST", "/v1/sync/now", nil, nil)
	call(t, work, "POST", "/v1/sync/now", nil, nil)

	var st sync.Status
	if code := call(t, work, "POST", "/v1/sync/signout", map[string]any{"remove_local": true}, &st); code != http.StatusOK || st.SignedIn {
		t.Fatalf("sign out: %d %+v", code, st)
	}
	if n := networks(t, work); n != 0 {
		t.Errorf("%d networks are still on the computer that was cleared", n)
	}
	call(t, home, "POST", "/v1/sync/now", nil, &st)
	if n := networks(t, home); n != had || !st.SignedIn {
		t.Errorf("the other computer has %d of %d networks: %+v", n, had, st)
	}
	if code := call(t, home, "POST", "/v1/sync/signout", map[string]any{}, &st); code != http.StatusOK || st.SignedIn {
		t.Fatalf("sign out: %d %+v", code, st)
	}
	if n := networks(t, home); n != had {
		t.Errorf("signing out removed networks: %d of %d left", n, had)
	}
}

// Every new recovery key needs the password, and is the only one that works after that.
func TestRecoveryKeysOfTheAccount(t *testing.T) {
	t.Parallel()
	server := syncServer(t)
	home, other := serveSynced(t, "home"), serveSynced(t, "other")
	const old, fresh = "correct horse battery", "another long password"
	var key struct {
		RecoveryKey string `json:"recovery_key"`
	}
	ask := func(path string, body map[string]any) (string, int) {
		t.Helper()
		key.RecoveryKey = ""
		code := call(t, home, "POST", "/v1/sync/"+path, body, &key)
		return key.RecoveryKey, code
	}
	first, code := ask("signup", map[string]any{"server": server, "user": "alex", "password": old})
	if code != http.StatusOK || first == "" {
		t.Fatalf("sign up: %d", code)
	}
	keys := []string{first}
	for _, path := range []string{"recovery-key", "rekey"} {
		if k, code := ask(path, map[string]any{"password": "wrong password"}); code < 400 || k != "" {
			t.Errorf("%s with a wrong password: %d", path, code)
		}
		k, code := ask(path, map[string]any{"password": old})
		if code != http.StatusOK || k == "" {
			t.Fatalf("%s: %d", path, code)
		}
		keys = append(keys, k)
	}
	recoverWith := func(k string) int {
		return call(t, other, "POST", "/v1/sync/recover", map[string]any{"server": server, "user": "alex", "recovery_key": k, "password": fresh}, nil)
	}
	for i, k := range keys[:2] {
		if code := recoverWith(k); code < 400 {
			t.Fatalf("recovery key %d still works: %d", i+1, code)
		}
	}
	if code := recoverWith(strings.ToLower(keys[2])); code != http.StatusOK {
		t.Fatalf("the newest recovery key: %d", code)
	}
	if code := call(t, home, "POST", "/v1/sync/password", map[string]any{"old_password": old, "new_password": "yet another password"}, nil); code < 400 {
		t.Errorf("the old password still changes the account: %d", code)
	}
}
