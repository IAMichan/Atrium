package syncserver

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"

	"github.com/IAMichan/atrium/core/internal/sync/crypt"
	"github.com/IAMichan/atrium/core/internal/sync/proto"
)

// Somebody with a stolen session can do little without the password, and may not keep the owner from
// signing that session out either.
func TestAStolenSessionCannotKeepTheOwnerFromSigningItOut(t *testing.T) {
	r := newRig(t, nil)
	m := r.signup("devon")
	stolen := r.login(m)
	var id string
	_, b := r.do("GET", "/v1/devices", stolen, nil)
	var list []proto.Device
	_ = json.Unmarshal(b, &list)
	for _, d := range list {
		if d.Current {
			id = d.ID
		}
	}
	wrong := proto.DeleteAccountRequest{AuthKey: []byte("not the password, 32 bytes long!")}
	last := 0
	for range 70 {
		last, _ = r.do("POST", "/v1/account/delete", stolen, wrong)
	}
	if last != http.StatusTooManyRequests {
		t.Fatalf("guessing goes on: %d", last)
	}
	for range 70 {
		last, _ = r.do("POST", "/v1/challenge", stolen, nil)
	}
	if last != http.StatusTooManyRequests {
		t.Fatalf("challenges without end: %d", last)
	}
	if code, b := r.do("DELETE", "/v1/devices/"+id, m.tok, proto.RevokeDeviceRequest{Proof: r.proof(m, "revoke", proto.RevokeBind(id))}); code != http.StatusNoContent {
		t.Fatalf("the owner is locked out: %d %s", code, b)
	}
	if code, _ := r.do("GET", "/v1/account", stolen, nil); code != http.StatusUnauthorized {
		t.Errorf("the stolen session still works: %d", code)
	}
}

func TestChangesComeInPartsOfALimitedSize(t *testing.T) {
	r := newRig(t, func(c *Config) { c.QuotaBytes = 64 << 20 })
	m := r.signup("alex")
	const all = 60 // of 200 kB
	for i := range all / 4 {
		if code, b := r.do("POST", "/v1/push", m.tok, proto.PushRequest{Items: items(string(rune('a'+i)), 4, 200<<10)}); code != http.StatusOK {
			t.Fatalf("push: %d %s", code, b)
		}
	}
	got, after, pages := map[string]bool{}, int64(0), 0
	for more := true; more; pages++ {
		out, err := r.s.readChanges(t.Context(), m.id, 0, after, "")
		if err != nil {
			t.Fatal(err)
		}
		size := 0
		for _, rec := range out.Records {
			got[rec.ID], after = true, rec.Rev
			size += len(rec.Blob)
		}
		if size > pageBytes || len(out.Records) == 0 {
			t.Fatalf("%d bytes in %d records", size, len(out.Records))
		}
		more = out.More
	}
	if len(got) != all || pages < 2 {
		t.Errorf("%d records in %d parts", len(got), pages)
	}
}

func TestLookingForNamesThatAreTakenWaits(t *testing.T) {
	r := newRig(t, nil)
	r.signup("devon")
	dk, rk := crypt.NewDataKey(), crypt.NewRecoveryKey()
	salt, kdf := crypt.NewSalt(), crypt.TestKDF()
	cr := crypt.FromPassword("pw", salt, kdf)
	req := proto.SignupRequest{User: "devon", Account: proto.Account{Salt: salt, KDF: kdf, AuthKey: cr.Auth,
		WrappedKey: crypt.WrapKey(cr.Wrap, dk, "devon"), KeyCheck: crypt.KeyCheck(dk), ProofKey: crypt.ProofKey(dk),
		RecoveryAuth: rk.Auth(), RecoveryBlob: rk.Wrap(dk, "devon")}}
	key := "taken|" + r.s.addrKey(fakeReq("127.0.0.1:1"))
	for range freeTaken - 1 {
		r.s.failedN(key, freeTaken)
	}
	if r.s.throttle(key) {
		t.Fatal("too strict")
	}
	if code, b := r.do("POST", "/v1/signup", "", req); code != http.StatusConflict {
		t.Fatalf("%d %s", code, b)
	}
	if !r.s.throttle(key) {
		t.Error("there is no end to it")
	}
}

func TestThePageStaysOnHTTPS(t *testing.T) {
	dir := t.TempDir()
	if err := os.Mkdir(filepath.Join(dir, "assets"), 0o750); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "assets", "a.js"), []byte("1"), 0o600); err != nil {
		t.Fatal(err)
	}
	mux := http.NewServeMux()
	(&Server{cfg: Config{WebDir: dir}}).webRoutes(mux)
	for host, want := range map[string]bool{"atrium.example": true, "nas.local:8443": false} {
		req := httptest.NewRequest(http.MethodGet, "/assets/a.js", nil)
		req.Host = host
		w := httptest.NewRecorder()
		mux.ServeHTTP(w, req)
		if got := w.Header().Get("Strict-Transport-Security") != ""; w.Code != http.StatusOK || got != want {
			t.Errorf("%s: %d %v", host, w.Code, got)
		}
	}
}
