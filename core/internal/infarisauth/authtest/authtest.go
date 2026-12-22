// Package authtest is a small stand-in for an Infaris Auth project, for tests.
package authtest

import (
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"
)

const (
	Ref  = "ap_aaaaaaaaaaaaaaaaaaaa"
	Key  = "ifr_pk_test"
	Code = "123456"
)

type Project struct {
	URL  string
	priv *ecdsa.PrivateKey

	mu    sync.Mutex
	flows map[string]string // email -> challenge
	Mails int
}

func b64(b []byte) string { return base64.RawURLEncoding.EncodeToString(b) }

func New(t *testing.T) *Project {
	t.Helper()
	priv, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	p := &Project{priv: priv, flows: map[string]string{}}
	ts := httptest.NewServer(http.StripPrefix("/auth/v1/"+Ref, p.handler()))
	t.Cleanup(ts.Close)
	p.URL = ts.URL + "/auth/v1/" + Ref
	return p
}

// Subject is the user id the project gives an address.
func Subject(email string) string {
	h := sha256.Sum256([]byte(email))
	return "usr-" + hex.EncodeToString(h[:8])
}

// Claims are those of a good token; change them to make a bad one.
func (p *Project) Claims(email string) map[string]any {
	now := time.Now().Unix()
	return map[string]any{"iss": p.URL, "aud": "authenticated", "sub": Subject(email), "sid": "s", "role": "authenticated",
		"ref": Ref, "email": email, "iat": now, "exp": now + 900}
}

func (p *Project) Token(email string) string { return p.Sign(p.Claims(email)) }

func (p *Project) Sign(claims map[string]any) string {
	h, _ := json.Marshal(map[string]string{"alg": "ES256", "kid": "k1"})
	c, _ := json.Marshal(claims)
	msg := b64(h) + "." + b64(c)
	sum := sha256.Sum256([]byte(msg))
	r, s, _ := ecdsa.Sign(rand.Reader, p.priv, sum[:])
	sig := make([]byte, 64)
	r.FillBytes(sig[:32])
	s.FillBytes(sig[32:])
	return msg + "." + b64(sig)
}

func answer(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

func refuse(w http.ResponseWriter, code string) {
	answer(w, 400, map[string]any{"error": map[string]string{"code": code, "message": code}})
}

func (p *Project) handler() http.Handler {
	const salt, number = "salt?expires=1", "42"
	work := sha256.Sum256([]byte(salt + number))
	mux := http.NewServeMux()
	mux.HandleFunc("GET /settings", func(w http.ResponseWriter, _ *http.Request) {
		answer(w, 200, map[string]any{"codeLength": 6, "allowSignups": true, "botProtection": true})
	})
	mux.HandleFunc("GET /challenge", func(w http.ResponseWriter, _ *http.Request) {
		answer(w, 200, map[string]any{"algorithm": "SHA-256", "challenge": hex.EncodeToString(work[:]), "maxnumber": 1000, "salt": salt, "signature": "s"})
	})
	mux.HandleFunc("GET /.well-known/jwks.json", func(w http.ResponseWriter, _ *http.Request) {
		pub, _ := p.priv.PublicKey.Bytes()
		answer(w, 200, map[string]any{"keys": []any{map[string]string{"kty": "EC", "crv": "P-256", "alg": "ES256", "kid": "k1", "x": b64(pub[1:33]), "y": b64(pub[33:])}}})
	})
	mux.HandleFunc("POST /otp", func(w http.ResponseWriter, r *http.Request) {
		var in struct {
			Email     string `json:"email"`
			Challenge string `json:"flow_challenge"`
			Altcha    string `json:"altcha"`
		}
		_ = json.NewDecoder(r.Body).Decode(&in)
		proof, _ := base64.StdEncoding.DecodeString(in.Altcha)
		if r.Header.Get("apikey") != Key || in.Challenge == "" || !strings.Contains(string(proof), `"number":`+number) {
			refuse(w, "bot_check_failed")
			return
		}
		p.mu.Lock()
		p.flows[in.Email] = in.Challenge
		p.Mails++
		p.mu.Unlock()
		answer(w, 200, map[string]any{"code_length": 6, "expires_in": 600})
	})
	mux.HandleFunc("POST /verify", func(w http.ResponseWriter, r *http.Request) {
		var in struct {
			Email    string `json:"email"`
			Code     string `json:"code"`
			Verifier string `json:"flow_verifier"`
		}
		_ = json.NewDecoder(r.Body).Decode(&in)
		sum := sha256.Sum256([]byte(in.Verifier))
		p.mu.Lock()
		ok := in.Code == Code && p.flows[in.Email] == b64(sum[:])
		if ok {
			delete(p.flows, in.Email)
		}
		p.mu.Unlock()
		if !ok {
			refuse(w, "invalid_code")
			return
		}
		answer(w, 200, map[string]any{"access_token": p.Token(in.Email)})
	})
	mux.HandleFunc("POST /logout", func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(204) })
	return mux
}
