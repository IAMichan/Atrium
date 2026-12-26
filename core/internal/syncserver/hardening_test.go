package syncserver

import (
	"bytes"
	"encoding/json"
	"fmt"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/IAMichan/atrium/core/internal/sync/crypt"
	"github.com/IAMichan/atrium/core/internal/sync/proto"
)

func fakeReq(remote string, xff ...string) *http.Request {
	req := httptest.NewRequest("POST", "/v1/prelogin", bytes.NewReader([]byte(`{"user":"x"}`)))
	req.RemoteAddr = remote
	for _, x := range xff {
		req.Header.Add("X-Forwarded-For", x)
	}
	return req
}

func TestTrustedProxyTakesRangesAndTheRightMostUntrustedAddress(t *testing.T) {
	r := newRig(t, func(c *Config) {
		c.TrustedProxies = []netip.Prefix{netip.MustParsePrefix("10.0.0.0/8"), netip.MustParsePrefix("fd00::/8")}
	})
	// The client wrote a fake address at the left; the proxy chain added the real one.
	req := fakeReq("10.1.2.3:4000", "1.1.1.1, 198.51.100.7, 10.9.9.9")
	if got := r.s.clientIP(req); got != "198.51.100.7" {
		t.Errorf("client address %q, want the right-most one that is not a proxy", got)
	}
	// Two header lines count as one list.
	req = fakeReq("10.1.2.3:4000", "1.1.1.1", "198.51.100.8, 10.0.0.9")
	if got := r.s.clientIP(req); got != "198.51.100.8" {
		t.Errorf("client address %q with two header lines", got)
	}
	// A peer outside the range is not believed, whatever it writes.
	req = fakeReq("203.0.113.5:4000", "198.51.100.7")
	if got := r.s.clientIP(req); got != "203.0.113.5" {
		t.Errorf("an untrusted peer decided its own address: %q", got)
	}
	// The setting itself accepts ranges and single addresses.
	c, err := ConfigFromEnv(func(k string) string {
		if k == "ATRIUM_SYNC_TRUSTED_PROXY" {
			return "172.28.0.0/24, 203.0.113.7 fd00::/8"
		}
		return ""
	})
	if err != nil || len(c.TrustedProxies) != 3 {
		t.Errorf("setting: %v %v", c.TrustedProxies, err)
	}
}

func TestAnUnconfiguredProxyIsWarnedAboutOnceAndDoesNotLockEveryoneOut(t *testing.T) {
	var logs bytes.Buffer
	r := newRig(t, func(c *Config) { c.Log = slog.New(slog.NewTextHandler(&logs, nil)) })
	// Everything arrives from the proxy's private address; nothing is trusted.
	for i := 0; i < 5; i++ {
		r.s.clientIP(fakeReq("172.18.0.2:5000", fmt.Sprintf("198.51.100.%d", i)))
	}
	out := logs.String()
	if strings.Count(out, "forwarded-for") != 1 {
		t.Fatalf("want exactly one warning, got log:\n%s", out)
	}
	if !strings.Contains(out, "ATRIUM_SYNC_TRUSTED_PROXY=172.18.0.2/32") || !strings.Contains(out, "level=WARN") {
		t.Errorf("the warning must name the setting and the address to put in it:\n%s", out)
	}
	// One bot behind that proxy must not use up what everybody else needs.
	h := r.s.Handler()
	prelogin := func(client string) int {
		req := fakeReq("172.18.0.2:5000", client)
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		return rec.Code
	}
	for i := 0; i < 60; i++ {
		prelogin("203.0.113.66") // the bot: far over the 20 a minute of a single address
	}
	if code := prelogin("198.51.100.1"); code != 200 {
		t.Errorf("an ordinary client behind an unconfigured proxy was locked out by one bot: %d", code)
	}
	// A public peer that sends the header gets no such room: it could simply be lying.
	if f := r.s.sharedFactor(fakeReq("203.0.113.5:1", "1.2.3.4")); f != 1 {
		t.Errorf("a public peer got a wide bucket: %d", f)
	}
	if f := r.s.sharedFactor(fakeReq("172.18.0.2:1")); f != 1 {
		t.Errorf("a private peer without forwarding headers got a wide bucket: %d", f)
	}
}

// --- re-keying: staging ---------------------------------------------------------

func (r *rig) login(m *member) string {
	r.t.Helper()
	code, b := r.do("POST", "/v1/login", "", proto.LoginRequest{User: m.name, AuthKey: m.auth})
	if code != 200 {
		r.t.Fatalf("login: %d %s", code, b)
	}
	var out proto.LoginResponse
	_ = json.Unmarshal(b, &out)
	return out.Session.Token
}

func items(prefix string, n, size int) []proto.PushItem {
	var l []proto.PushItem
	for i := 0; i < n; i++ {
		l = append(l, proto.PushItem{ID: fmt.Sprintf("%s%d", prefix, i), Blob: bytes.Repeat([]byte("x"), size)})
	}
	return l
}

// commitRekey asks to swap in what was staged under id, with the password.
func (r *rig) commitRekey(m *member, tok, id string, staged []proto.PushItem, hash []byte) (int, []byte) {
	r.t.Helper()
	dk2, rk2 := crypt.NewDataKey(), crypt.NewRecoveryKey()
	salt, kdf := crypt.NewSalt(), crypt.TestKDF()
	cr := crypt.FromPassword("new password", salt, kdf)
	_, b := r.do("GET", "/v1/account", tok, nil)
	var info proto.AccountInfo
	_ = json.Unmarshal(b, &info)
	if hash == nil {
		hash = proto.StageHash(staged)
	}
	req := proto.RekeyCommitRequest{ID: id, Count: len(staged), StageHash: hash, AtRev: info.Rev, OldAuthKey: m.auth, Salt: salt, KDF: kdf,
		AuthKey: cr.Auth, WrappedKey: crypt.WrapKey(cr.Wrap, dk2, m.name), KeyCheck: crypt.KeyCheck(dk2), ProofKey: crypt.ProofKey(dk2),
		RecoveryAuth: rk2.Auth(), RecoveryBlob: rk2.Wrap(dk2, m.name)}
	return r.do("POST", "/v1/rekey/commit", tok, req)
}

func TestStagedRecordsCountAgainstTheQuota(t *testing.T) {
	r := newRig(t, func(c *Config) { c.QuotaBytes = 50 << 10 })
	m := r.signup("alex")
	var last int
	for i := 0; i < 4; i++ { // 4 x 20 KiB is over 50 KiB, one record at a time stays small
		last, _ = r.do("POST", "/v1/rekey/stage", m.tok, proto.RekeyStageRequest{ID: "r1", Items: items(fmt.Sprintf("p%d-", i), 1, 20<<10)})
	}
	if last != 413 {
		t.Errorf("staging more than the account may hold was accepted: %d", last)
	}
}

func TestACommitOnlySwapsInWhatWasStaged(t *testing.T) {
	r := newRig(t, nil)
	m := r.signup("alex")
	r.do("POST", "/v1/push", m.tok, proto.PushRequest{Items: []proto.PushItem{{ID: "old", Blob: []byte("b")}}})
	staged := items("n", 3, 10)
	if code, b := r.do("POST", "/v1/rekey/stage", m.tok, proto.RekeyStageRequest{ID: "r1", Items: staged}); code != 200 {
		t.Fatalf("stage: %d %s", code, b)
	}
	// The same number of records, but not the ones that were meant: refused.
	other := items("n", 3, 11)
	if code, _ := r.commitRekey(m, m.tok, "r1", staged, proto.StageHash(other)); code != 409 {
		t.Errorf("a commit over different records was accepted: %d", code)
	}
	if code, b := r.commitRekey(m, m.tok, "r1", staged, nil); code != 200 {
		t.Fatalf("the right commit was refused: %d %s", code, b)
	}
}

func TestOneStagingPerAccountAndAnotherSessionNeedsProofToReplaceIt(t *testing.T) {
	r := newRig(t, nil)
	m := r.signup("alex")
	second := r.login(m)
	mine := items("a", 2, 10)
	if code, b := r.do("POST", "/v1/rekey/stage", m.tok, proto.RekeyStageRequest{ID: "mine", Items: mine}); code != 200 {
		t.Fatalf("stage: %d %s", code, b)
	}
	// Another session cannot wipe it by starting its own.
	code, b := r.do("POST", "/v1/rekey/stage", second, proto.RekeyStageRequest{ID: "theirs", Items: items("z", 1, 10)})
	if code != 409 || !strings.Contains(string(b), "staging_busy") {
		t.Fatalf("a second staging was allowed: %d %s", code, b)
	}
	// A wrong password does not help it either.
	if code, _ = r.do("POST", "/v1/rekey/stage", second, proto.RekeyStageRequest{ID: "theirs", Items: items("z", 1, 10), OldAuthKey: bytes.Repeat([]byte{1}, 32)}); code != 403 {
		t.Errorf("a wrong password took over the staging: %d", code)
	}
	// The first one is still whole and can be committed.
	if code, b = r.commitRekey(m, m.tok, "mine", mine, nil); code != 200 {
		t.Errorf("the owner's staging was damaged: %d %s", code, b)
	}
}

func TestTakingOverAStagingWorksWithThePasswordAndAbandonedOnesExpire(t *testing.T) {
	r := newRig(t, nil)
	m := r.signup("blake")
	second := r.login(m)
	mine := items("a", 2, 10)
	r.do("POST", "/v1/rekey/stage", m.tok, proto.RekeyStageRequest{ID: "mine", Items: mine})
	theirs := items("z", 2, 10)
	if code, b := r.do("POST", "/v1/rekey/stage", second, proto.RekeyStageRequest{ID: "theirs", Items: theirs, OldAuthKey: m.auth}); code != 200 {
		t.Fatalf("takeover with the password: %d %s", code, b)
	}
	if code, _ := r.commitRekey(m, m.tok, "mine", mine, nil); code != 409 {
		t.Errorf("a replaced staging could still be committed: %d", code)
	}
	// Abandoned: nobody finishes it, so after a while it is gone and anyone may start.
	r.clk.add(rekeyIdle + time.Minute)
	if code, b := r.do("POST", "/v1/rekey/stage", m.tok, proto.RekeyStageRequest{ID: "later", Items: items("l", 1, 10)}); code != 200 {
		t.Errorf("an abandoned staging still blocks: %d %s", code, b)
	}
	if code, _ := r.commitRekey(m, second, "theirs", theirs, nil); code != 409 {
		t.Errorf("an expired staging was committed: %d", code)
	}
}

// --- re-keying: epochs ------------------------------------------------------------

func TestASessionFromBeforeAReKeyCanReadButNotWriteOrApprove(t *testing.T) {
	r := newRig(t, nil)
	m := r.signup("casey")
	old := r.login(m)
	staged := items("n", 2, 10)
	r.do("POST", "/v1/rekey/stage", m.tok, proto.RekeyStageRequest{ID: "r1", Items: staged})
	if code, b := r.commitRekey(m, m.tok, "r1", staged, nil); code != 200 {
		t.Fatalf("rekey: %d %s", code, b)
	}
	stale := func(method, path string, in any) {
		t.Helper()
		code, b := r.do(method, path, old, in)
		if code != 409 || !strings.Contains(string(b), "epoch_stale") {
			t.Errorf("%s %s from a session of before the re-key: %d %s", method, path, code, b)
		}
	}
	stale("POST", "/v1/push", proto.PushRequest{Items: []proto.PushItem{{ID: "sealed-with-the-old-key", Blob: []byte("b")}}})
	stale("POST", "/v1/rekey/stage", proto.RekeyStageRequest{ID: "x", Items: items("q", 1, 5)})
	stale("POST", "/v1/password", proto.SetPasswordRequest{})
	stale("POST", "/v1/pair/someone/approve", nil)
	// It can still read, which is how the device learns that its key is outdated.
	if code, _ := r.do("GET", "/v1/changes?since=0", old, nil); code != 200 {
		t.Errorf("reading was refused: %d", code)
	}
	if code, _ := r.do("GET", "/v1/account", old, nil); code != 200 {
		t.Errorf("account info was refused: %d", code)
	}
	// Nothing of it landed.
	_, b := r.do("GET", "/v1/changes?since=0", m.tok, nil)
	if strings.Contains(string(b), "sealed-with-the-old-key") {
		t.Error("a record from an old session was stored")
	}
	// The session that did the re-key, and a new login, write normally.
	for _, tok := range []string{m.tok, r.loginWith(m, "new password")} {
		if code, b := r.do("POST", "/v1/push", tok, proto.PushRequest{Items: []proto.PushItem{{ID: "fine", Blob: []byte("b")}}}); code != 200 {
			t.Errorf("a current session was refused: %d %s", code, b)
		}
	}
}

func (r *rig) loginWith(m *member, password string) string {
	r.t.Helper()
	_, b := r.do("POST", "/v1/prelogin", "", proto.PreloginRequest{User: m.name})
	var pre proto.PreloginResponse
	_ = json.Unmarshal(b, &pre)
	cr := crypt.FromPassword(password, pre.Salt, pre.KDF)
	code, b := r.do("POST", "/v1/login", "", proto.LoginRequest{User: m.name, AuthKey: cr.Auth})
	if code != 200 {
		r.t.Fatalf("login: %d %s", code, b)
	}
	var out proto.LoginResponse
	_ = json.Unmarshal(b, &out)
	return out.Session.Token
}

func TestChangingThePasswordDoesNotMakeSessionsStale(t *testing.T) {
	r := newRig(t, nil)
	m := r.signup("drew")
	other := r.login(m)
	salt, kdf := crypt.NewSalt(), crypt.TestKDF()
	np := crypt.FromPassword("another password", salt, kdf)
	req := proto.SetPasswordRequest{Salt: salt, KDF: kdf, AuthKey: np.Auth, WrappedKey: []byte("w"), OldAuthKey: m.auth}
	if code, b := r.do("POST", "/v1/password", m.tok, req); code != 204 && code != 200 {
		t.Fatalf("password: %d %s", code, b)
	}
	if code, b := r.do("POST", "/v1/push", other, proto.PushRequest{Items: []proto.PushItem{{ID: "a", Blob: []byte("b")}}}); code != 200 {
		t.Errorf("a password change made another device stale: %d %s", code, b)
	}
}

func TestADamagedServerKeyIsNotReplaced(t *testing.T) {
	dir := t.TempDir()
	first, err := secret(dir)
	if err != nil {
		t.Fatal(err)
	}
	if again, err := secret(dir); err != nil || !bytes.Equal(first, again) {
		t.Fatalf("the key changed: %v", err)
	}
	path := filepath.Join(dir, "server.key")
	if err := os.WriteFile(path, first[:7], 0o600); err != nil {
		t.Fatal(err)
	}
	if _, err := secret(dir); err == nil {
		t.Error("started with a damaged key")
	}
	if b, _ := os.ReadFile(path); !bytes.Equal(b, first[:7]) {
		t.Error("the damaged key was replaced")
	}
	unreadable := t.TempDir()
	if err := os.Mkdir(filepath.Join(unreadable, "server.key"), 0o700); err != nil {
		t.Fatal(err)
	}
	if _, err := secret(unreadable); err == nil {
		t.Error("started without reading the key that is there")
	}
}

// What is cleared by itself: only what can no longer be used, and of nobody else.
func TestCleanupRemovesOnlyWhatIsOver(t *testing.T) {
	r := newRig(t, nil)
	idle, busy := r.signup("idle"), r.signup("busy")
	now := r.clk.now()
	ago := func(d time.Duration) int64 { return now.Add(-d).UnixMilli() }
	const day = 24 * time.Hour
	session := func(id string, kind sessionKind, created, seen time.Duration, epoch int) {
		t.Helper()
		if _, err := r.s.db.Exec(`INSERT INTO sessions (id, user_id, token_hash, created, last_seen, epoch, kind) VALUES (?, ?, ?, ?, ?, ?, ?)`,
			id, busy.id, []byte(id), ago(created), ago(seen), epoch, kind); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := r.s.db.Exec(`UPDATE users SET key_epoch = 2 WHERE id = ?`, busy.id); err != nil {
		t.Fatal(err)
	}
	session("computer", onComputer, 400*day, 179*day, 2)
	session("computer-over", onComputer, 400*day, 181*day, 2)
	session("browser", inBrowser, 179*day, 29*day, 2)
	session("browser-idle", inBrowser, 60*day, 31*day, 2)
	session("browser-old", inBrowser, 181*day, 0, 2)
	session("old-key", onComputer, 60*day, 6*day, 1)
	session("old-key-over", onComputer, 60*day, 8*day, 1)
	session("paired", onComputer, 9*time.Minute, 9*time.Minute, 2)
	session("never-fetched", onComputer, 11*time.Minute, 11*time.Minute, 2)
	for id, made := range map[string]time.Duration{"paired": 9 * time.Minute, "never-fetched": 11 * time.Minute} {
		if _, err := r.s.db.Exec(`INSERT INTO pairs (id, secret_hash, user_id, label, commit_hash, state, device_id, created) VALUES (?, x'00', ?, 'x', x'00', 'minted', ?, ?)`,
			"pair-"+id, busy.id, id, ago(made)); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := r.s.db.Exec(`DELETE FROM known_addr`); err != nil {
		t.Fatal(err)
	}
	for addr, seen := range map[string]time.Duration{"known": 89 * day, "forgotten": 91 * day} {
		if _, err := r.s.db.Exec(`INSERT INTO known_addr (user_id, addr, seen) VALUES (?, ?, ?)`, busy.id, addr, ago(seen)); err != nil {
			t.Fatal(err)
		}
	}

	r.s.cleanup(t.Context())

	left := func(query string, args ...any) string {
		t.Helper()
		rows, err := r.s.db.Query(query, args...)
		if err != nil {
			t.Fatal(err)
		}
		defer rows.Close()
		var all []string
		for rows.Next() {
			var id string
			if err = rows.Scan(&id); err != nil {
				t.Fatal(err)
			}
			all = append(all, id)
		}
		return strings.Join(all, " ")
	}
	if got := left(`SELECT id FROM sessions WHERE user_id = ? AND token_hash = CAST(id AS BLOB) ORDER BY id`, busy.id); got != "browser computer old-key paired" {
		t.Errorf("sessions left: %s", got)
	}
	if got := left(`SELECT id FROM pairs`); got != "pair-paired" {
		t.Errorf("pairings left: %s", got)
	}
	if got := left(`SELECT addr FROM known_addr`); got != "known" {
		t.Errorf("addresses left: %s", got)
	}
	for _, m := range []*member{idle, busy} {
		if code, _ := r.do("GET", "/v1/account", m.tok, nil); code != 200 {
			t.Errorf("%s was signed out: %d", m.name, code)
		}
	}
}

// A new recovery key takes the place of the old one, and only a device that has the data key can make it.
func TestANewRecoveryKeyReplacesTheOldOne(t *testing.T) {
	r := newRig(t, nil)
	m := r.signup("alex")
	confirm := func() int {
		code, _ := r.do("POST", "/v1/recovery/confirm", m.tok, proto.ProofRequest{Proof: r.proof(m, "recovery-confirm", nil)})
		return code
	}
	confirmed := func() bool {
		var info proto.AccountInfo
		_, b := r.do("GET", "/v1/account", m.tok, nil)
		_ = json.Unmarshal(b, &info)
		return info.RecoveryConfirmed
	}
	opens := func(rk crypt.RecoveryKey) bool {
		code, b := r.do("POST", "/v1/recover/blob", "", proto.RecoverBlobRequest{User: m.name, RecoveryAuth: rk.Auth()})
		var out proto.RecoverBlobResponse
		if code != 200 || json.Unmarshal(b, &out) != nil {
			return false
		}
		dk, err := rk.Unwrap(out.RecoveryBlob, m.name)
		return err == nil && bytes.Equal(dk, m.dk)
	}
	if code := confirm(); code != 200 && code != 204 || !confirmed() {
		t.Fatalf("setup: the first key is not confirmed (%d)", code)
	}

	next := crypt.NewRecoveryKey()
	req := proto.SetRecoveryRequest{RecoveryAuth: next.Auth(), RecoveryBlob: next.Wrap(m.dk, m.name)}
	stolen := *m
	stolen.dk = crypt.NewDataKey() // somebody with the session, without the data key
	req.Proof = r.proof(&stolen, "recovery", req.Bind())
	if code, _ := r.do("POST", "/v1/recovery", m.tok, req); code != 403 {
		t.Errorf("a new key without the data key: %d", code)
	}
	bad := proto.SetRecoveryRequest{RecoveryAuth: next.Auth()[:31], RecoveryBlob: req.RecoveryBlob}
	bad.Proof = r.proof(m, "recovery", bad.Bind())
	if code, _ := r.do("POST", "/v1/recovery", m.tok, bad); code != 400 {
		t.Errorf("half a key: %d", code)
	}
	if !opens(m.rk) || opens(next) || !confirmed() {
		t.Fatal("a refused request changed the recovery key")
	}

	req.Proof = r.proof(m, "recovery", req.Bind())
	if code, b := r.do("POST", "/v1/recovery", m.tok, req); code != 200 && code != 204 {
		t.Fatalf("%d %s", code, b)
	}
	if opens(m.rk) {
		t.Error("the old recovery key still works")
	}
	if !opens(next) {
		t.Error("the new recovery key does not work")
	}
	if confirmed() {
		t.Error("the new key counts as written down before the person said so")
	}
}
