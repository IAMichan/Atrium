package syncserver

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http"
	"testing"

	"github.com/IAMichan/atrium/core/internal/infarisauth/authtest"
	"github.com/IAMichan/atrium/core/internal/sync/crypt"
	"github.com/IAMichan/atrium/core/internal/sync/proto"
)

func (r *rig) as(token, path string, in any) (int, string) {
	r.t.Helper()
	b, _ := json.Marshal(in)
	req, _ := http.NewRequest("POST", r.ts.URL+path, bytes.NewReader(b))
	req.Header.Set(proto.IdentityHeader, token)
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		r.t.Fatal(err)
	}
	defer res.Body.Close()
	out, _ := io.ReadAll(res.Body)
	return res.StatusCode, errCodeOf(out)
}

func signupFor(name string) proto.SignupRequest {
	dk, rk, salt, kdf := crypt.NewDataKey(), crypt.NewRecoveryKey(), crypt.NewSalt(), crypt.TestKDF()
	cr := crypt.FromPassword(rk.Format(), salt, kdf)
	return proto.SignupRequest{User: name, Account: proto.Account{Salt: salt, KDF: kdf, AuthKey: cr.Auth,
		WrappedKey: crypt.WrapKey(cr.Wrap, dk, name), KeyCheck: crypt.KeyCheck(dk), ProofKey: crypt.ProofKey(dk),
		RecoveryAuth: rk.Auth(), RecoveryBlob: rk.Wrap(dk, name)}}
}

func TestAnAccountOfInfarisAuthNeedsItsOwnersToken(t *testing.T) {
	p := authtest.New(t)
	r := newRig(t, func(c *Config) { c.AuthURL, c.AuthKey = p.URL, authtest.Key })
	name := proto.InfarisPrefix + authtest.Subject("a@example.com")
	mine, theirs := p.Token("a@example.com"), p.Token("b@example.com")

	if code, e := r.as(theirs, "/v1/signup", signupFor(name)); code != 401 || e != "identity_needed" {
		t.Fatalf("signup for somebody else: %d %s", code, e)
	}
	if code, e := r.as(mine, "/v1/signup", signupFor("plain name")); code != 403 || e != "identity_needed" {
		t.Fatalf("a name without an address: %d %s", code, e)
	}
	if code, e := r.as(mine, "/v1/signup", signupFor(name)); code != 200 {
		t.Fatalf("signup: %d %s", code, e)
	}
	commit := crypt.Random(32)
	for path, in := range map[string]any{
		"/v1/prelogin": proto.PreloginRequest{User: name}, "/v1/login": proto.LoginRequest{User: name},
		"/v1/recover/blob":  proto.RecoverBlobRequest{User: name},
		"/v1/recover/reset": proto.RecoverResetRequest{User: name},
		// Another spelling of the same account must not slip past the check.
		"/v1/reset/request": proto.ResetRequest{User: "  INFARIS:" + authtest.Subject("a@example.com")},
		"/v1/reset/confirm": proto.ResetRequest{User: name},
		"/v1/pair/start":    proto.PairStartRequest{User: name, Commit: commit},
	} {
		for who, tok := range map[string]string{"nobody": "", "somebody else": theirs} {
			if code, e := r.as(tok, path, in); code != 401 || e != "identity_needed" {
				t.Errorf("%s as %s: %d %s", path, who, code, e)
			}
		}
	}
	if code, _ := r.as(mine, "/v1/pair/start", proto.PairStartRequest{User: name, Commit: commit}); code != 200 {
		t.Errorf("the owner may ask for approval: %d", code)
	}
	// The token alone opens nothing.
	if code, e := r.as(mine, "/v1/login", proto.LoginRequest{User: name, AuthKey: make([]byte, 32)}); code != 401 || e != "unauthorized" {
		t.Errorf("login without the key: %d %s", code, e)
	}
}

func TestAccountsWithAPasswordStayReachable(t *testing.T) {
	p, dir := authtest.New(t), t.TempDir()
	old := newRig(t, func(c *Config) { c.DataDir = dir })
	if code, e := old.as("", "/v1/signup", signupFor("michan")); code != 200 {
		t.Fatalf("signup: %d %s", code, e)
	}
	_ = old.s.Close()

	r := newRig(t, func(c *Config) { c.DataDir, c.AuthURL, c.AuthKey = dir, p.URL, authtest.Key })
	res, err := http.Get(r.ts.URL + "/v1/auth")
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	var info proto.AuthInfo
	if err = json.NewDecoder(res.Body).Decode(&info); err != nil || info.Method != proto.MethodInfaris || !info.Passwords {
		t.Fatalf("%+v %v", info, err)
	}
	if code, e := r.as("", "/v1/prelogin", proto.PreloginRequest{User: "michan"}); code != 200 {
		t.Fatalf("prelogin: %d %s", code, e)
	}
}

func TestHostingNamesForTheProject(t *testing.T) {
	env := map[string]string{"NEXT_PUBLIC_INFARIS_AUTH_URL": "https://example.com/a", "NEXT_PUBLIC_INFARIS_AUTH_KEY": "ifr_pk_x"}
	c, err := ConfigFromEnv(func(k string) string { return env[k] })
	if err != nil || c.AuthURL != "https://example.com/a" || c.AuthKey != "ifr_pk_x" {
		t.Fatalf("%q %q %v", c.AuthURL, c.AuthKey, err)
	}
}

func TestWithoutInfarisAuthNobodyCanTakeSuchAName(t *testing.T) {
	r := newRig(t, nil)
	if code, e := r.as("", "/v1/signup", signupFor("infaris:someone")); code != 401 || e != "identity_needed" {
		t.Fatalf("%d %s", code, e)
	}
}

func TestTheSecretKeyIsNeverHandedOut(t *testing.T) {
	cfg := Config{DataDir: t.TempDir(), AuthURL: "https://example.com/auth/v1/" + authtest.Ref, AuthKey: "ifr_sk_x"}
	if s, err := New(cfg); err == nil {
		_ = s.Close()
		t.Fatal("a secret key was accepted")
	}
}
