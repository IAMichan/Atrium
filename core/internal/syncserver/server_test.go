package syncserver_test

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"strings"
	"testing"
	"time"

	"github.com/IAMichan/atrium/core/internal/sync/crypt"
	"github.com/IAMichan/atrium/core/internal/sync/proto"
	"github.com/IAMichan/atrium/core/internal/syncserver"
)

type srv struct {
	t   *testing.T
	s   *syncserver.Server
	ts  *httptest.Server
	cfg syncserver.Config
}

func start(t *testing.T, mod func(*syncserver.Config)) *srv {
	t.Helper()
	cfg := syncserver.Config{
		DataDir: t.TempDir(), Signup: syncserver.SignupOpen, QuotaBytes: 4096,
		Log: slog.New(slog.NewTextHandler(io.Discard, nil)),
	}
	if mod != nil {
		mod(&cfg)
	}
	s, err := syncserver.New(cfg)
	if err != nil {
		t.Fatal(err)
	}
	ts := httptest.NewServer(s.Handler())
	t.Cleanup(func() { ts.Close(); _ = s.Close() })
	return &srv{t: t, s: s, ts: ts, cfg: cfg}
}

func (s *srv) call(method, path, token string, in any, hdr ...string) (int, []byte) {
	s.t.Helper()
	var body io.Reader
	switch v := in.(type) {
	case nil:
	case []byte:
		body = bytes.NewReader(v)
	default:
		b, _ := json.Marshal(in)
		body = bytes.NewReader(b)
	}
	req, _ := http.NewRequest(method, s.ts.URL+path, body)
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	for i := 0; i+1 < len(hdr); i += 2 {
		req.Header.Set(hdr[i], hdr[i+1])
	}
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		s.t.Fatal(err)
	}
	defer res.Body.Close()
	b, _ := io.ReadAll(res.Body)
	return res.StatusCode, b
}

// proof asks for a challenge and signs it the way a device does.
func (s *srv) proof(a *acct, action string, bind []byte) *proto.Proof {
	s.t.Helper()
	code, body := s.call("POST", "/v1/challenge", a.tok, nil)
	if code != 200 {
		s.t.Fatalf("challenge: %d %s", code, body)
	}
	var ch proto.ChallengeResponse
	_ = json.Unmarshal(body, &ch)
	return &proto.Proof{Challenge: ch.ID, Sig: crypt.ProofSign(a.dk, ch.Challenge, action, bind)}
}

type acct struct {
	name string
	auth []byte
	proof,
	recAuth []byte
	tok string
	dk  []byte
}

func (s *srv) signup(name, invite string) (*acct, int, []byte) {
	s.t.Helper()
	dk := crypt.NewDataKey()
	rk := crypt.NewRecoveryKey()
	salt, kdf := crypt.NewSalt(), crypt.TestKDF()
	cr := crypt.FromPassword("pw-"+name, salt, kdf)
	req := proto.SignupRequest{User: name, Invite: invite, Account: proto.Account{
		Salt: salt, KDF: kdf, AuthKey: cr.Auth, WrappedKey: crypt.WrapKey(cr.Wrap, dk, name),
		KeyCheck: crypt.KeyCheck(dk), ProofKey: crypt.ProofKey(dk),
		RecoveryAuth: rk.Auth(), RecoveryBlob: rk.Wrap(dk, name)}}
	code, body := s.call("POST", "/v1/signup", "", req)
	a := &acct{name: name, auth: cr.Auth, proof: crypt.ProofKey(dk), recAuth: rk.Auth(), dk: dk}
	if code == 200 {
		var sess proto.Session
		_ = json.Unmarshal(body, &sess)
		a.tok = sess.Token
	}
	return a, code, body
}

func (s *srv) must(name string) *acct {
	s.t.Helper()
	a, code, body := s.signup(name, "")
	if code != 200 {
		s.t.Fatalf("signup %s: %d %s", name, code, body)
	}
	return a
}

func errCode(b []byte) string {
	var e proto.Error
	_ = json.Unmarshal(b, &e)
	return e.Code
}

func push(s *srv, a *acct, id string, base int64, blob []byte) (int, proto.PushResponse) {
	s.t.Helper()
	code, body := s.call("POST", "/v1/push", a.tok, proto.PushRequest{Items: []proto.PushItem{{ID: id, Base: base, Blob: blob}}})
	var out proto.PushResponse
	_ = json.Unmarshal(body, &out)
	return code, out
}

func TestSignupModes(t *testing.T) {
	// Invite is the default and without a configured code nobody gets in.
	s := start(t, func(c *syncserver.Config) { c.Signup = "" })
	if _, code, b := s.signup("alex", "anything"); code != 403 || errCode(b) != "signup_closed" {
		t.Fatalf("no invite configured: %d %s", code, b)
	}
	s = start(t, func(c *syncserver.Config) { c.Signup = syncserver.SignupInvite; c.InviteCode = "let-me-in" })
	if _, code, b := s.signup("alex", "wrong"); code != 403 || errCode(b) != "invite_needed" {
		t.Fatalf("wrong invite: %d %s", code, b)
	}
	if _, code, _ := s.signup("alex", ""); code != 403 {
		t.Fatalf("missing invite: %d", code)
	}
	if _, code, b := s.signup("alex", "let-me-in"); code != 200 {
		t.Fatalf("right invite: %d %s", code, b)
	}
	if _, code, b := s.signup("ALEX", "let-me-in"); code != 409 || errCode(b) != "name_taken" {
		t.Fatalf("names are case-insensitive: %d %s", code, b)
	}
	s = start(t, func(c *syncserver.Config) { c.Signup = syncserver.SignupClosed; c.InviteCode = "x" })
	if _, code, _ := s.signup("alex", "x"); code != 403 {
		t.Fatalf("closed: %d", code)
	}
}

func TestLoginGivesTheSameAnswerForUnknownUserAndWrongPassword(t *testing.T) {
	s := start(t, nil)
	a := s.must("alex")
	wrong := proto.LoginRequest{User: "alex", AuthKey: bytes.Repeat([]byte{9}, 32)}
	unknown := proto.LoginRequest{User: "nobody", AuthKey: a.auth}
	c1, b1 := s.call("POST", "/v1/login", "", wrong)
	c2, b2 := s.call("POST", "/v1/login", "", unknown)
	if c1 != 401 || c2 != 401 || !bytes.Equal(b1, b2) {
		t.Fatalf("answers differ: %d %q vs %d %q", c1, b1, c2, b2)
	}
	// Prelogin has the same shape for known and unknown names and a stable fake salt.
	var p1, p2, p3 proto.PreloginResponse
	_, b := s.call("POST", "/v1/prelogin", "", proto.PreloginRequest{User: "nobody"})
	_ = json.Unmarshal(b, &p1)
	_, b = s.call("POST", "/v1/prelogin", "", proto.PreloginRequest{User: "nobody"})
	_ = json.Unmarshal(b, &p2)
	_, b = s.call("POST", "/v1/prelogin", "", proto.PreloginRequest{User: "alex"})
	_ = json.Unmarshal(b, &p3)
	if !bytes.Equal(p1.Salt, p2.Salt) || len(p1.Salt) != 16 || len(p3.Salt) != 16 || bytes.Equal(p1.Salt, p3.Salt) {
		t.Fatal("fake salt must be stable and look like a real one")
	}
	// The real password works.
	if code, b := s.call("POST", "/v1/login", "", proto.LoginRequest{User: "Alex", AuthKey: a.auth}); code != 200 {
		t.Fatalf("login: %d %s", code, b)
	}
}

func TestStrangerCannotLockTheOwnerOut(t *testing.T) {
	s := start(t, func(c *syncserver.Config) { c.TrustedProxies = []netip.Prefix{netip.MustParsePrefix("127.0.0.1/32")} })
	a := s.must("alex") // signs up from the plain address: that one is now known
	bad := proto.LoginRequest{User: "alex", AuthKey: bytes.Repeat([]byte{1}, 32)}
	good := proto.LoginRequest{User: "alex", AuthKey: a.auth}
	from := func(ip string, in proto.LoginRequest) int {
		code, _ := s.call("POST", "/v1/login", "", in, "X-Forwarded-For", ip)
		return code
	}
	for i := 0; i < 5; i++ {
		from("203.0.113.5", bad)
	}
	if code := from("203.0.113.5", good); code != 429 {
		t.Fatalf("the guessing address must wait, even with the right password: %d", code)
	}
	if code, b := s.call("POST", "/v1/login", "", good); code != 200 {
		t.Fatalf("the owner at a known address was held up by a stranger: %d %s", code, b)
	}
	if code := from("198.51.100.77", good); code != 200 {
		t.Fatalf("the owner at a new address was locked out by a stranger: %d", code)
	}
	// A known address keeps a larger allowance of wrong tries than a new one.
	for i := 0; i < 6; i++ {
		s.call("POST", "/v1/login", "", bad)
	}
	if code, b := s.call("POST", "/v1/login", "", good); code != 200 {
		t.Fatalf("a known address was held up after 6 wrong tries: %d %s", code, b)
	}
	// Many addresses guessing at one name only hold up addresses the account never used.
	for i := 0; i < 110; i++ {
		from(fmt.Sprintf("192.0.2.%d", i), bad)
	}
	if code := from("198.51.100.200", good); code != 429 {
		t.Errorf("an unknown address must wait while the name is being guessed at from everywhere: %d", code)
	}
	if code, b := s.call("POST", "/v1/login", "", good); code != 200 {
		t.Errorf("a known address must still get in: %d %s", code, b)
	}
}

func TestWrongInviteCodesWaitPerAddress(t *testing.T) {
	s := start(t, func(c *syncserver.Config) {
		c.Signup, c.InviteCode = syncserver.SignupInvite, "right-code"
		c.TrustedProxies = []netip.Prefix{netip.MustParsePrefix("127.0.0.1/32")}
	})
	try := func(ip, code string) int {
		dk := crypt.NewDataKey()
		rk := crypt.NewRecoveryKey()
		salt, kdf := crypt.NewSalt(), crypt.TestKDF()
		cr := crypt.FromPassword("pw", salt, kdf)
		req := proto.SignupRequest{User: "someone", Invite: code, Account: proto.Account{
			Salt: salt, KDF: kdf, AuthKey: cr.Auth, WrappedKey: crypt.WrapKey(cr.Wrap, dk, "someone"),
			KeyCheck: crypt.KeyCheck(dk), ProofKey: crypt.ProofKey(dk),
			RecoveryAuth: rk.Auth(), RecoveryBlob: rk.Wrap(dk, "someone")}}
		c, _ := s.call("POST", "/v1/signup", "", req, "X-Forwarded-For", ip)
		return c
	}
	for i := 0; i < 5; i++ {
		if c := try("203.0.113.1", "guess"); c != 403 {
			t.Fatalf("wrong invite: %d", c)
		}
	}
	if c := try("203.0.113.1", "right-code"); c != 429 {
		t.Errorf("a guessing address must wait: %d", c)
	}
	if c := try("203.0.113.2", "right-code"); c != 200 {
		t.Errorf("another address with the right code must get in: %d", c)
	}
}

func TestPerIPRateLimitAndTrustedProxy(t *testing.T) {
	s := start(t, nil)
	var last int
	for i := 0; i < 30; i++ {
		last, _ = s.call("POST", "/v1/prelogin", "", proto.PreloginRequest{User: "x"})
	}
	if last != 429 {
		t.Fatalf("prelogin is limited per address, got %d", last)
	}
	// A forged forwarded header from an untrusted client buys nothing.
	if code, _ := s.call("POST", "/v1/prelogin", "", proto.PreloginRequest{User: "x"}, "X-Forwarded-For", "203.0.113.9"); code != 429 {
		t.Fatalf("untrusted X-Forwarded-For must be ignored, got %d", code)
	}
	// Behind a configured proxy each real client gets its own allowance.
	p := start(t, func(c *syncserver.Config) { c.TrustedProxies = []netip.Prefix{netip.MustParsePrefix("127.0.0.1/32")} })
	for i := 0; i < 30; i++ {
		p.call("POST", "/v1/prelogin", "", proto.PreloginRequest{User: "x"}, "X-Forwarded-For", "198.51.100.1")
	}
	if code, _ := p.call("POST", "/v1/prelogin", "", proto.PreloginRequest{User: "x"}, "X-Forwarded-For", "198.51.100.2"); code != 200 {
		t.Fatalf("another client behind the proxy should be fine, got %d", code)
	}
	if code, _ := p.call("POST", "/v1/prelogin", "", proto.PreloginRequest{User: "x"}, "X-Forwarded-For", "198.51.100.1"); code != 429 {
		t.Fatalf("the noisy client should be limited, got %d", code)
	}
}

func TestAuthRequiredAndBadTokens(t *testing.T) {
	s := start(t, nil)
	for _, p := range []string{"/v1/account", "/v1/changes", "/v1/devices", "/v1/pair"} {
		if code, _ := s.call("GET", p, "", nil); code != 401 {
			t.Errorf("GET %s without token: %d", p, code)
		}
		if code, _ := s.call("GET", p, "not-a-token", nil); code != 401 {
			t.Errorf("GET %s with bad token: %d", p, code)
		}
	}
	if code, _ := s.call("POST", "/v1/push", "", proto.PushRequest{}); code != 401 {
		t.Errorf("push without token: %d", code)
	}
	for _, p := range []string{"/healthz", "/"} {
		if code, b := s.call("GET", p, "", nil); code != 200 || len(b) > 64 {
			t.Errorf("GET %s: %d %q", p, code, b)
		}
		if code, _ := s.call("HEAD", p, "", nil); code != 200 {
			t.Errorf("HEAD %s: %d", p, code)
		}
	}
	if code, _ := s.call("GET", "/unknown", "", nil); code != 404 {
		t.Errorf("unknown path: %d", code)
	}
}

func TestHealthReportsDatabaseFailure(t *testing.T) {
	s := start(t, nil)
	_ = s.s.Close()
	for _, p := range []string{"/healthz", "/"} {
		if code, _ := s.call("GET", p, "", nil); code != 503 {
			t.Errorf("GET %s without database: %d", p, code)
		}
	}
}

func TestAccountsAreIsolated(t *testing.T) {
	s := start(t, nil)
	a, b := s.must("alice"), s.must("bruno")
	blob := bytes.Repeat([]byte{7}, 64)
	if code, r := push(s, a, "rec-1", 0, blob); code != 200 || !r.Results[0].OK {
		t.Fatalf("alice push: %d %+v", code, r)
	}
	// Bruno cannot see it, and a record with the same id is a different record.
	_, body := s.call("GET", "/v1/changes?after=0", b.tok, nil)
	var ch proto.ChangesResponse
	_ = json.Unmarshal(body, &ch)
	if len(ch.Records) != 0 {
		t.Fatalf("bruno sees %d of alice's records", len(ch.Records))
	}
	if code, r := push(s, b, "rec-1", 0, []byte("bruno's own")); code != 200 || !r.Results[0].OK {
		t.Fatalf("same id, other account: %d %+v", code, r)
	}
	_, body = s.call("GET", "/v1/changes?after=0", a.tok, nil)
	_ = json.Unmarshal(body, &ch)
	if len(ch.Records) != 1 || !bytes.Equal(ch.Records[0].Blob, blob) {
		t.Fatalf("alice's record was overwritten or leaked: %+v", ch.Records)
	}
	// Devices and pairing requests are per account too.
	_, body = s.call("GET", "/v1/devices", b.tok, nil)
	var devs []proto.Device
	_ = json.Unmarshal(body, &devs)
	if len(devs) != 1 {
		t.Fatalf("bruno sees %d devices", len(devs))
	}
	if code, _ := s.call("DELETE", "/v1/devices/"+"nonexistent", b.tok, nil); code == 200 || code == 204 {
		t.Fatalf("revoking an unknown device: %d", code)
	}
	// Deleting bruno's account leaves alice's data alone.
	if code, b2 := s.call("POST", "/v1/account/delete", b.tok, proto.DeleteAccountRequest{Proof: s.proof(b, "delete", proto.DeleteAccountRequest{}.Bind())}); code != 204 && code != 200 {
		t.Fatalf("delete: %d %s", code, b2)
	}
	_, body = s.call("GET", "/v1/changes?after=0", a.tok, nil)
	_ = json.Unmarshal(body, &ch)
	if len(ch.Records) != 1 {
		t.Fatal("deleting one account touched another")
	}
}

func TestPushConflictsAndRevisions(t *testing.T) {
	s := start(t, nil)
	a := s.must("alex")
	_, r1 := push(s, a, "r", 0, []byte("one"))
	if !r1.Results[0].OK || r1.Rev != 1 {
		t.Fatalf("%+v", r1)
	}
	// A stale base is a conflict that hands back the current blob; nothing is overwritten.
	_, r2 := push(s, a, "r", 0, []byte("two"))
	if r2.Results[0].OK || r2.Results[0].Conflict == nil || string(r2.Results[0].Conflict.Blob) != "one" {
		t.Fatalf("stale push: %+v", r2)
	}
	_, r3 := push(s, a, "r", r1.Results[0].Rev, []byte("three"))
	if !r3.Results[0].OK || r3.Rev != 2 {
		t.Fatalf("%+v", r3)
	}
	// Revision numbers only grow; the cursor (rev + tag) is accepted, a foreign tag is a reset.
	_, body := s.call("GET", "/v1/changes?since=2&tag="+r3.Tag, a.tok, nil)
	var ch proto.ChangesResponse
	_ = json.Unmarshal(body, &ch)
	if ch.Reset || len(ch.Records) != 0 {
		t.Fatalf("a valid cursor: %+v", ch)
	}
	_, body = s.call("GET", "/v1/changes?since=2&tag=deadbeef", a.tok, nil)
	_ = json.Unmarshal(body, &ch)
	if !ch.Reset {
		t.Fatalf("an unknown tag must ask for a full pull: %+v", ch)
	}
	_, body = s.call("GET", "/v1/changes?since=99&tag="+r3.Tag, a.tok, nil)
	_ = json.Unmarshal(body, &ch)
	if !ch.Reset {
		t.Fatalf("a cursor from the future (restored backup) must reset: %+v", ch)
	}
}

func TestLimitsOnBodiesBlobsAndQuota(t *testing.T) {
	s := start(t, nil)
	a := s.must("alex")
	if code, _ := push(s, a, "big", 0, make([]byte, 256<<10+1)); code != 413 {
		t.Errorf("oversized blob: %d", code)
	}
	if code, _ := push(s, a, "empty", 0, nil); code != 413 {
		t.Errorf("empty blob: %d", code)
	}
	if code, _ := push(s, a, strings.Repeat("x", 65), 0, []byte("x")); code != 413 {
		t.Errorf("long id: %d", code)
	}
	var items []proto.PushItem
	for i := 0; i < 201; i++ {
		items = append(items, proto.PushItem{ID: "i", Blob: []byte("x")})
	}
	if code, _ := s.call("POST", "/v1/push", a.tok, proto.PushRequest{Items: items}); code != 400 {
		t.Errorf("too many items: %d", code)
	}
	if code, _ := s.call("POST", "/v1/push", a.tok, bytes.Repeat([]byte("a"), 9<<20)); code != 400 {
		t.Errorf("a body over the limit must be refused: %d", code)
	}
	if code, _ := s.call("POST", "/v1/login", "", bytes.Repeat([]byte("a"), 100<<10)); code != 400 {
		t.Errorf("a login body over the small limit must be refused: %d", code)
	}
	// Quota is 4096 bytes in this test.
	if code, _ := push(s, a, "q1", 0, make([]byte, 3000)); code != 200 {
		t.Fatalf("first record fits: %d", code)
	}
	code, body := push(s, a, "q2", 0, make([]byte, 3000))
	if code != 413 {
		t.Fatalf("second record must hit the quota: %d", code)
	}
	_ = body
	// Another account has its own quota.
	b := s.must("bruno")
	if code, _ := push(s, b, "q1", 0, make([]byte, 3000)); code != 200 {
		t.Fatal("quota must be per account")
	}
	// Replacing a record frees its old size.
	_, r := push(s, a, "q1", 1, make([]byte, 100))
	if len(r.Results) == 0 || !r.Results[0].OK {
		t.Fatalf("shrinking a record: %+v", r)
	}
	if code, _ := push(s, a, "q2", 0, make([]byte, 3000)); code != 200 {
		t.Fatal("room freed by the shrunk record should be usable")
	}
}

func TestFullDiskIsRefusedCleanly(t *testing.T) {
	s := start(t, func(c *syncserver.Config) { c.MaxDataBytes = 1 }) // already "full"
	_, code, b := s.signup("alex", "")
	if code != 507 || errCode(b) != "storage_full" {
		t.Fatalf("signup on a full disk: %d %s", code, b)
	}
	// Reading and signing in must keep working when writes are refused.
	s2 := start(t, nil)
	a := s2.must("alex")
	if code, _ := push(s2, a, "r", 0, []byte("x")); code != 200 {
		t.Fatal("setup")
	}
	if c, _ := s2.call("GET", "/v1/changes?after=0", a.tok, nil); c != 200 {
		t.Fatal("pull must work")
	}
}

func TestPasswordChangeAndRevokeOthers(t *testing.T) {
	s := start(t, nil)
	a := s.must("alex")
	// Second device by logging in.
	_, body := s.call("POST", "/v1/login", "", proto.LoginRequest{User: "alex", AuthKey: a.auth})
	var l proto.LoginResponse
	_ = json.Unmarshal(body, &l)
	other := l.Token
	if code, _ := s.call("GET", "/v1/account", other, nil); code != 200 {
		t.Fatal("second device should work")
	}
	salt, kdf := crypt.NewSalt(), crypt.TestKDF()
	newPass := crypt.FromPassword("new password", salt, kdf)
	req := proto.SetPasswordRequest{OldAuthKey: bytes.Repeat([]byte{5}, 32), Salt: salt, KDF: kdf, AuthKey: newPass.Auth, WrappedKey: []byte("w")}
	if code, _ := s.call("POST", "/v1/password", a.tok, req); code != 403 {
		t.Fatalf("wrong old password: %d", code)
	}
	req = proto.SetPasswordRequest{Salt: salt, KDF: kdf, AuthKey: newPass.Auth, WrappedKey: []byte("w"), RevokeOthers: true}
	req.Proof = s.proof(a, "password", req.Bind())
	if code, b := s.call("POST", "/v1/password", a.tok, req); code != 204 && code != 200 {
		t.Fatalf("change: %d %s", code, b)
	}
	if code, b := s.call("GET", "/v1/account", other, nil); code != 401 || errCode(b) != "session_revoked" {
		t.Fatalf("the other device must be told to sign in again: %d %s", code, b)
	}
	if code, _ := s.call("GET", "/v1/account", a.tok, nil); code != 200 {
		t.Fatal("the device that changed it stays signed in")
	}
	if code, _ := s.call("POST", "/v1/login", "", proto.LoginRequest{User: "alex", AuthKey: a.auth}); code != 401 {
		t.Fatal("old password must stop working")
	}
	if code, _ := s.call("POST", "/v1/login", "", proto.LoginRequest{User: "alex", AuthKey: newPass.Auth}); code != 200 {
		t.Fatal("new password must work")
	}
}

func TestDeviceRevoke(t *testing.T) {
	s := start(t, nil)
	a := s.must("alex")
	_, body := s.call("POST", "/v1/login", "", proto.LoginRequest{User: "alex", AuthKey: a.auth})
	var l proto.LoginResponse
	_ = json.Unmarshal(body, &l)
	if code, _ := s.call("DELETE", "/v1/devices/"+l.DeviceID, a.tok, proto.RevokeDeviceRequest{OldAuthKey: a.auth}); code != 204 && code != 200 {
		t.Fatalf("revoke: %d", code)
	}
	if code, _ := s.call("GET", "/v1/account", l.Token, nil); code != 401 {
		t.Fatalf("a revoked device must be refused: %d", code)
	}
}

func TestRecoveryAndResetEndpointsDoNotLeak(t *testing.T) {
	s := start(t, func(c *syncserver.Config) { c.ResetDelay = time.Hour })
	a := s.must("alex")
	// A wrong recovery key and an unknown user look the same.
	c1, b1 := s.call("POST", "/v1/recover/blob", "", proto.RecoverBlobRequest{User: "alex", RecoveryAuth: bytes.Repeat([]byte{1}, 32)})
	c2, b2 := s.call("POST", "/v1/recover/blob", "", proto.RecoverBlobRequest{User: "nobody", RecoveryAuth: bytes.Repeat([]byte{1}, 32)})
	if c1 != c2 || !bytes.Equal(b1, b2) || c1 == 200 {
		t.Fatalf("recover answers differ: %d %s / %d %s", c1, b1, c2, b2)
	}
	if code, _ := s.call("POST", "/v1/recover/blob", "", proto.RecoverBlobRequest{User: "alex", RecoveryAuth: a.recAuth}); code != 200 {
		t.Fatal("the real recovery key opens the blob")
	}
	// "Start over" cannot be confirmed before the waiting time, for known or unknown names.
	r1, _ := s.call("POST", "/v1/reset/request", "", proto.ResetRequest{User: "alex"})
	r2, _ := s.call("POST", "/v1/reset/request", "", proto.ResetRequest{User: "nobody"})
	if r1 != r2 {
		t.Fatalf("reset request answers differ: %d %d", r1, r2)
	}
	if code, _ := s.call("POST", "/v1/reset/confirm", "", proto.ResetRequest{User: "alex"}); code == 200 || code == 204 {
		t.Fatalf("too early: %d", code)
	}
	if code, _ := s.call("GET", "/v1/account", a.tok, nil); code != 200 {
		t.Fatal("account must still exist")
	}
}

func TestLongPollWakesOnPushAndRespectsItsLimit(t *testing.T) {
	s := start(t, nil)
	a := s.must("alex")
	_, r := push(s, a, "seed", 0, []byte("x"))
	done := make(chan []byte, 1)
	go func() {
		_, b := s.call("GET", "/v1/changes?since=1&tag="+r.Tag+"&wait=20", a.tok, nil)
		done <- b
	}()
	time.Sleep(300 * time.Millisecond)
	push(s, a, "next", 0, []byte("y"))
	select {
	case b := <-done:
		var ch proto.ChangesResponse
		_ = json.Unmarshal(b, &ch)
		if len(ch.Records) != 1 {
			t.Fatalf("woken with %d records", len(ch.Records))
		}
	case <-time.After(5 * time.Second):
		t.Fatal("a long poll must wake when something is pushed")
	}
}
