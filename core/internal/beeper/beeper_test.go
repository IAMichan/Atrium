package beeper

import (
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"testing"
	"time"
)

// fakeBeeper answers like Beeper Desktop 4.3 (see its /v1/spec).
func fakeBeeper(t *testing.T, revoked *bool) *Importer {
	t.Helper()
	var challenge, redirect string
	mux := http.NewServeMux()
	mux.HandleFunc("GET /v1/info", func(w http.ResponseWriter, _ *http.Request) {
		_, _ = io.WriteString(w, `{"app":{"name":"Beeper","version":"4.3.448"}}`)
	})
	mux.HandleFunc("POST /oauth/register", func(w http.ResponseWriter, r *http.Request) {
		var in struct {
			RedirectURIs []string `json:"redirect_uris"`
			Scope        string
		}
		_ = json.NewDecoder(r.Body).Decode(&in)
		if in.Scope != "read" {
			t.Errorf("asked for scope %q", in.Scope)
		}
		redirect = in.RedirectURIs[0]
		w.WriteHeader(201)
		_, _ = io.WriteString(w, `{"client_id":"c1"}`)
	})
	mux.HandleFunc("GET /oauth/authorize", func(w http.ResponseWriter, r *http.Request) {
		q := r.URL.Query()
		challenge = q.Get("code_challenge")
		http.Redirect(w, r, redirect+"?"+url.Values{"code": {"code1"}, "state": {q.Get("state")}}.Encode(), http.StatusFound)
	})
	mux.HandleFunc("POST /oauth/token", func(w http.ResponseWriter, r *http.Request) {
		sum := sha256.Sum256([]byte(r.FormValue("code_verifier")))
		if r.FormValue("code") != "code1" || base64.RawURLEncoding.EncodeToString(sum[:]) != challenge {
			w.WriteHeader(400)
			return
		}
		_, _ = io.WriteString(w, `{"access_token":"t1","token_type":"Bearer","scope":"read"}`)
	})
	mux.HandleFunc("POST /oauth/revoke", func(_ http.ResponseWriter, r *http.Request) { *revoked = r.FormValue("token") == "t1" })
	mux.HandleFunc("GET /v1/accounts", func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer t1" {
			w.WriteHeader(401)
			return
		}
		_, _ = io.WriteString(w, `[
			{"accountID":"matrix","bridge":{"id":"matrix","type":"matrix"},"network":"Beeper","user":{"id":"@a:beeper.com"}},
			{"accountID":"local-whatsapp_ba_1","bridge":{"id":"local-whatsapp","type":"whatsapp"},"network":"WhatsApp","user":{"id":"1","fullName":"Ann","phoneNumber":"+31600000000"}},
			{"accountID":"slackgo.T1-U1","network":"Slack","user":{"id":"2","username":"ann"}},
			{"accountID":"imessage","bridge":{"id":"imessage","type":"imessage"},"network":"iMessage","user":{"id":"3"}}]`)
	})
	ts := httptest.NewServer(mux)
	t.Cleanup(ts.Close)
	im := New()
	im.Base = ts.URL
	return im
}

func TestImportReadsTheAccountsAndGivesTheAccessBack(t *testing.T) {
	revoked := false
	im := fakeBeeper(t, &revoked)
	id, address, err := im.Start(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	short, cancel := context.WithTimeout(context.Background(), 10*time.Millisecond)
	defer cancel()
	if _, ready, werr := im.Wait(short, id); ready || werr != nil {
		t.Errorf("ready before the approval: %v %v", ready, werr)
	}
	res, err := http.Get(address) // the browser of the person who approves
	if err != nil {
		t.Fatal(err)
	}
	_ = res.Body.Close()
	got, ready, err := im.Wait(context.Background(), id)
	if err != nil || !ready || len(got) != 3 {
		t.Fatalf("accounts: %+v %v %v", got, ready, err)
	}
	if got[0] != (Account{Network: "whatsapp", Name: "WhatsApp", Label: "Ann", Phone: "+31600000000"}) ||
		got[1].Network != "slack" || got[1].Label != "ann" || got[2].Network != "" || got[2].Name != "iMessage" {
		t.Errorf("accounts: %+v", got)
	}
	if !revoked {
		t.Error("Atrium kept its access to Beeper")
	}
}

func TestTheCallbackNeedsTheRightState(t *testing.T) {
	revoked := false
	im := fakeBeeper(t, &revoked)
	id, _, err := im.Start(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	res, err := http.Get(im.cur.redirect + "?code=stolen&state=wrong")
	if err != nil {
		t.Fatal(err)
	}
	_ = res.Body.Close()
	if res.StatusCode != 404 {
		t.Errorf("a wrong state got %d", res.StatusCode)
	}
	res, err = http.Get(im.cur.redirect + "?error=access_denied&state=" + im.cur.state)
	if err != nil {
		t.Fatal(err)
	}
	_ = res.Body.Close()
	if _, _, err = im.Wait(context.Background(), id); err != ErrDenied {
		t.Errorf("after a no: %v", err)
	}
	if _, _, err = im.Wait(context.Background(), "other"); err != ErrNoImport {
		t.Errorf("unknown import: %v", err)
	}
}

func TestBeeperIsNotRunning(t *testing.T) {
	im := New()
	im.Base = "http://127.0.0.1:1"
	if _, _, err := im.Start(context.Background()); err != ErrNotRunning {
		t.Errorf("got %v", err)
	}
}

func TestNetworkID(t *testing.T) {
	for in, want := range map[string]string{
		"discordgo": "discord", "snapchat": "snapchat", "slackgo.T-U": "slack", "local-whatsapp": "whatsapp", "Facebook Messenger": "messenger",
		"facebookgo": "messenger", "instagramgo": "instagram", "gmessages": "gmessages", "X": "twitter", "twitter": "twitter",
		"iMessage": "", "Xbox": "", "googlechat": "", "": "",
	} {
		if got := NetworkID(in); got != want {
			t.Errorf("%q: %q, want %q", in, got, want)
		}
	}
}
