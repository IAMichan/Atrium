package api

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"path/filepath"
	"strings"
	"testing"

	"github.com/rs/zerolog"

	"github.com/IAMichan/atrium/core/internal/events"
	"github.com/IAMichan/atrium/core/internal/mail"
	"github.com/IAMichan/atrium/core/internal/media"
	"github.com/IAMichan/atrium/core/internal/store"
)

type roundTrip func(*http.Request) (*http.Response, error)

func (f roundTrip) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func answer(status int, typ, body string) (*http.Response, error) {
	return &http.Response{StatusCode: status, Header: http.Header{"Content-Type": {typ}}, Body: io.NopCloser(strings.NewReader(body))}, nil
}

// keyServer is an always-on Atrium whose services are fn.
func keyServer(t *testing.T, fn roundTrip) *Server {
	t.Helper()
	dir := t.TempDir()
	hub := events.NewHub()
	st, err := store.Open(context.Background(), filepath.Join(dir, "atrium.db"), hub)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = st.Close() })
	md, err := media.New(filepath.Join(dir, "media"))
	if err != nil {
		t.Fatal(err)
	}
	s, err := New(Options{Log: zerolog.Nop(), Store: st, Media: md, Hub: hub, Token: strings.Repeat("x", 32), AlwaysOn: true})
	if err != nil {
		t.Fatal(err)
	}
	s.outside.client = &http.Client{Transport: fn}
	return s
}

func ask(t *testing.T, h http.Handler, method, path, body string) (int, string) {
	t.Helper()
	w := httptest.NewRecorder()
	h.ServeHTTP(w, httptest.NewRequest(method, path, strings.NewReader(body)))
	return w.Code, w.Body.String()
}

const (
	gifKey = "giphy-secret"
	aiKey  = "sk-secret"
)

func TestKeysGoInAndNeverComeOut(t *testing.T) {
	t.Parallel()
	s := keyServer(t, func(*http.Request) (*http.Response, error) { return nil, errors.New("offline") })
	h := s.Remote()
	all := ""
	do := func(method, path, body string, want int) string {
		t.Helper()
		code, out := ask(t, h, method, path, body)
		if code != want {
			t.Errorf("%s %s %s: %d %s", method, path, body, code, out)
		}
		all += out
		return out
	}
	do("GET", "/v1/keys", "", 200)
	do("PUT", "/v1/keys/giphy", `{"value":"`+gifKey+`"}`, 200)
	do("PUT", "/v1/keys/giphy", `{"value":"two words"}`, 400)
	do("PUT", "/v1/keys/giphy", `{}`, 400)
	do("PUT", "/v1/keys/other", `{"value":"x"}`, 404)
	do("PUT", "/v1/keys/ai", `{"value":"`+aiKey+`","url":"https://ai.example/v1/"}`, 200)
	do("PUT", "/v1/keys/ai", `{"url":"https://ai.example/v2"}`, 200)
	do("PUT", "/v1/keys/ai", `{"url":"https://evil.example/v1"}`, 400)
	if got := do("GET", "/v1/keys", "", 200); !strings.Contains(got, `"ai":true,"ai_url":"https://ai.example/v2","giphy":true`) {
		t.Error(got)
	}
	do("GET", "/v1/gifs?q=cat", "", 422)
	do("POST", "/v1/ai/chat", `{"model":"m","messages":[{"role":"user","content":"hi"}]}`, 422)
	if strings.Contains(all, gifKey) || strings.Contains(all, aiKey) {
		t.Errorf("a key came out: %s", all)
	}
	do("PUT", "/v1/keys/giphy", `{"value":""}`, 200)
	if got := do("GET", "/v1/keys", "", 200); !strings.Contains(got, `"giphy":false`) {
		t.Error(got)
	}
	do("GET", "/v1/gifs?q=cat", "", 400)
}

func TestTheAIServiceIsOnTheInternet(t *testing.T) {
	t.Parallel()
	h := keyServer(t, nil).Remote()
	for _, address := range []string{"", "http://ai.example/v1", "https://127.0.0.1/v1", "https://localhost/v1", "https://192.168.1.4/v1",
		"https://169.254.169.254/latest", "https://[::1]/v1", "https://db.internal/v1", "https://u:p@ai.example/v1", "https://ai.example/v1?key=x"} {
		body, _ := json.Marshal(map[string]string{"value": aiKey, "url": address})
		if code, out := ask(t, h, "PUT", "/v1/keys/ai", string(body)); code != 400 {
			t.Errorf("%s: %d %s", address, code, out)
		}
	}
	// A name that leads inside is only seen when it is dialled.
	inside := httptest.NewServer(http.NotFoundHandler())
	defer inside.Close()
	if res, err := mail.PublicClient().Get(inside.URL); err == nil {
		_ = res.Body.Close()
		t.Error("the client reaches this computer")
	}
}

func TestGifsOfTheCloud(t *testing.T) {
	t.Parallel()
	h := keyServer(t, func(r *http.Request) (*http.Response, error) {
		switch {
		case r.URL.String() == "https://media1.giphy.com/b.mp4":
			return answer(200, "video/mp4", "MP4")
		case r.URL.String() == "https://media1.giphy.com/a.webp":
			return answer(200, "image/webp", "RIFF")
		case r.URL.Host == "media1.giphy.com":
			return answer(200, "image/gif", "GIF89a")
		case r.URL.Host != "api.giphy.com" || r.URL.Query().Get("api_key") != gifKey:
			t.Errorf("asked %s", r.URL.Redacted())
			return answer(403, "text/plain", "")
		case r.URL.Path == "/v1/gifs/search" && r.URL.Query().Get("q") == "cat":
			image := func(u string) string {
				return `"images":{"fixed_width_small":{"url":"` + u + `","width":"100","height":"80"}}`
			}
			return answer(200, "application/json", `{"data":[{"id":"abc1","title":"Cat",`+image("https://media1.giphy.com/a.gif")+`},
				{"id":"abc3","images":{"fixed_width_downsampled":{"url":"https://media1.giphy.com/a.gif","webp":"https://media1.giphy.com/a.webp","width":"200","height":"80"}}},
				{"id":"abc2",`+image("https://evil.example/a.gif")+`}]}`)
		case r.URL.Path == "/v1/gifs/abc1":
			return answer(200, "application/json", `{"data":{"id":"abc1","images":{"original":{"url":"https://media9.evil.example/x","size":"99999999"},
				"downsized":{"url":"https://media1.giphy.com/b.gif"},"fixed_height":{"mp4":"https://media1.giphy.com/b.mp4","mp4_size":"3"}}}}`)
		case r.URL.Path == "/v1/gifs/abc2":
			return answer(200, "application/json", `{"data":{"id":"abc2","images":{"original":{"url":"https://media1.giphy.com/c.gif"}}}}`)
		}
		return answer(404, "text/plain", "")
	}).Remote()
	ask(t, h, "PUT", "/v1/keys/giphy", `{"value":"`+gifKey+`"}`)
	code, out := ask(t, h, "GET", "/v1/gifs?q=cat", "")
	var list []gifPreview
	want := base64.StdEncoding.EncodeToString([]byte("GIF89a"))
	if json.Unmarshal([]byte(out), &list) != nil || code != 200 || len(list) != 2 || list[0].Preview != "data:image/gif;base64,"+want || list[0].Width != 100 ||
		list[1].Preview != "data:image/webp;base64,"+base64.StdEncoding.EncodeToString([]byte("RIFF")) {
		t.Errorf("%d %s", code, out)
	}
	var later []gifPreview
	code, out = ask(t, h, "GET", "/v1/gifs?q=cat&previews=later", "")
	if json.Unmarshal([]byte(out), &later) != nil || code != 200 || len(later) != 2 || later[0].Preview != "" ||
		later[0].From != "https://media1.giphy.com/a.gif" || later[1].From != "https://media1.giphy.com/a.webp" {
		t.Fatalf("previews later: %d %s", code, out)
	}
	if code, out = ask(t, h, "GET", "/v1/gif-preview?from="+url.QueryEscape(later[0].From), ""); code != 200 || !strings.Contains(out, "data:image/gif;base64,"+want) {
		t.Errorf("one preview: %d %s", code, out)
	}
	for _, from := range []string{"", "https://evil.example/a.gif", "http://media1.giphy.com/a.gif", "https://media1.giphy.com:8080/a.gif"} {
		if code, _ = ask(t, h, "GET", "/v1/gif-preview?from="+url.QueryEscape(from), ""); code != 400 {
			t.Errorf("a preview from %q: %d", from, code)
		}
	}
	if code, out = ask(t, h, "GET", "/v1/gifs/abc1", ""); code != 200 || !strings.Contains(out, want) {
		t.Errorf("%d %s", code, out)
	}
	mp4 := base64.StdEncoding.EncodeToString([]byte("MP4"))
	if code, out = ask(t, h, "GET", "/v1/gifs/abc1?video=true", ""); code != 200 || !strings.Contains(out, mp4) {
		t.Errorf("as a video: %d %s", code, out)
	}
	if code, out = ask(t, h, "GET", "/v1/gifs/abc2?video=true", ""); code != 200 || !strings.Contains(out, want) {
		t.Errorf("without a video: %d %s", code, out)
	}
	if code, _ = ask(t, h, "GET", "/v1/gifs/abc9", ""); code != 422 {
		t.Errorf("a missing one: %d", code)
	}
}

func TestAIOfTheCloud(t *testing.T) {
	t.Parallel()
	s := keyServer(t, func(r *http.Request) (*http.Response, error) {
		if r.URL.Host != "ai.example" || r.Header.Get("Authorization") != "Bearer "+aiKey {
			t.Errorf("asked %s", r.URL)
		}
		if r.URL.Path == "/v1/audio/transcriptions" {
			if err := r.ParseMultipartForm(1 << 20); err != nil || r.FormValue("model") != "whisper" || len(r.MultipartForm.File["file"]) != 1 {
				t.Errorf("form: %v %v", err, r.MultipartForm)
			}
			return answer(200, "application/json", `{"text":" Hello. "}`)
		}
		body, _ := io.ReadAll(r.Body)
		if strings.Contains(string(body), "wrong") {
			return answer(401, "application/json", `{"error":"`+aiKey+`"}`)
		}
		return answer(200, "application/json", `{"choices":[{"message":{"content":[{"text":"O"},{"text":"K"}]}}]}`)
	})
	h := s.Remote()
	ask(t, h, "PUT", "/v1/keys/ai", `{"value":"`+aiKey+`","url":"https://ai.example/v1"}`)
	if code, out := ask(t, h, "POST", "/v1/ai/chat", `{"model":"m","messages":[{"role":"user","content":"hi"}]}`); code != 200 || !strings.Contains(out, `"text":"OK"`) {
		t.Errorf("%d %s", code, out)
	}
	if code, out := ask(t, h, "POST", "/v1/ai/chat", `{"model":"wrong","messages":[{"role":"user","content":"hi"}]}`); code != 422 || strings.Contains(out, aiKey) {
		t.Errorf("%d %s", code, out)
	}
	id, size, err := s.Media.Put(strings.NewReader("OggS"))
	if err != nil {
		t.Fatal(err)
	}
	if err = s.Store.PutMediaMeta(t.Context(), store.MediaMeta{ID: id, Mime: "audio/ogg", Name: "v", Size: size}); err != nil {
		t.Fatal(err)
	}
	if code, out := ask(t, h, "POST", "/v1/ai/transcribe", `{"model":"whisper","media_id":"`+id+`"}`); code != 200 || !strings.Contains(out, `"Hello."`) {
		t.Errorf("%d %s", code, out)
	}
	if code, out := ask(t, h, "POST", "/v1/ai/hear", `{"model":"whisper","audio":"UklGRg=="}`); code != 200 || !strings.Contains(out, `"Hello."`) {
		t.Errorf("%d %s", code, out)
	}
}

// A computer has none of this itself, for a browser or for its own app, but passes it on.
func TestKeysAreOnlyForAnAlwaysOnAtrium(t *testing.T) {
	t.Parallel()
	s := keyServer(t, nil)
	s.AlwaysOn = false
	mux := s.routes()
	for pattern := range keyRoutes {
		method, path, _ := strings.Cut(pattern, " ")
		path = strings.NewReplacer("{", "", "}", "").Replace(path)
		r := httptest.NewRequest(method, path, nil)
		if _, got := mux.Handler(r); got != pattern || !opensThere(pattern) {
			t.Errorf("%s goes to %q", pattern, got)
		}
		if code, _ := ask(t, mux, method, path, "{}"); code != http.StatusNotFound {
			t.Errorf("%s here: %d", pattern, code)
		}
		if code, _ := ask(t, s.Remote(), method, path, "{}"); code != http.StatusForbidden {
			t.Errorf("%s from elsewhere: %d", pattern, code)
		}
	}
	if u, _ := url.Parse("https://api.openai.com/v1"); s.outside.safe(u) != nil {
		t.Error("the usual address is refused")
	}
}
