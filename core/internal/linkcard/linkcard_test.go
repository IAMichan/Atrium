package linkcard

import (
	"bytes"
	"errors"
	"image"
	"image/png"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
)

func TestIn(t *testing.T) {
	t.Parallel()
	for text, want := range map[string]string{
		"no link":                        "",
		"See https://example.com/a?b=c.": "https://example.com/a?b=c",
		"(https://en.wikipedia.org/wiki/Go_(game))":            "https://en.wikipedia.org/wiki/Go_(game)",
		"*https://example.com*, or https://other.example":      "https://example.com",
		"HTTP://Example.com":                                   "HTTP://Example.com",
		"mailto:a@b.example ftp://x.example https:// nothing!": "",
	} {
		if got := In(text); got != want {
			t.Errorf("%q: got %q, want %q", text, got, want)
		}
	}
}

func site(t *testing.T) (*httptest.Server, Fetcher) {
	t.Helper()
	var pic bytes.Buffer
	_ = png.Encode(&pic, image.NewRGBA(image.Rect(0, 0, 60, 30)))
	mux := http.NewServeMux()
	page := func(path, body string) {
		mux.HandleFunc(path, func(w http.ResponseWriter, r *http.Request) {
			if len(r.Cookies()) > 0 || r.Referer() != "" {
				t.Error("the request says too much", r.Header)
			}
			w.Header().Set("Content-Type", "text/html; charset=iso-8859-1")
			_, _ = w.Write([]byte(body))
		})
	}
	page("/card", `<html><head><title>Plain</title><meta property="og:title" content="Caf`+"\xe9"+` &amp; more">
		<meta name="description" content=" two
		lines "><meta property="og:site_name" content="Site"><meta property="og:image" content="/pic.png"></head>
		<body><meta property="og:description" content="from the page"></body>`)
	page("/plain", `<title>Only a title</title><p>text`)
	page("/empty", `<p>text`)
	page("/inside", `<title>T</title><meta property="og:image" content="https://10.0.0.1/pic.png">`)
	mux.HandleFunc("/pic.png", func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "image/png")
		_, _ = w.Write(pic.Bytes())
	})
	mux.Handle("/moved", http.RedirectHandler("/card", http.StatusFound))
	mux.Handle("/round", http.RedirectHandler("/round", http.StatusFound))
	mux.Handle("/away", http.RedirectHandler("https://10.0.0.1/", http.StatusFound))
	ts := httptest.NewTLSServer(mux)
	t.Cleanup(ts.Close)
	client := ts.Client()
	client.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	return ts, Fetcher{Client: client, Check: func(u *url.URL) error {
		if !strings.HasPrefix(ts.URL, "https://"+u.Host) {
			return errors.New("inside")
		}
		return nil
	}}
}

func TestFetch(t *testing.T) {
	t.Parallel()
	ts, f := site(t)
	for _, path := range []string{"/card", "/moved"} {
		c, err := f.Fetch(t.Context(), ts.URL+path)
		if err != nil || c.Title != "Café & more" || c.Description != "two lines" || c.SiteName != "Site" || !bytes.HasPrefix(c.Picture, []byte{0xff, 0xd8}) {
			t.Errorf("%s: %+v %v", path, c, err)
		}
	}
	for _, path := range []string{"/plain", "/inside"} {
		if c, err := f.Fetch(t.Context(), ts.URL+path); err != nil || c.Title == "" || c.Picture != nil {
			t.Errorf("%s: %+v %v", path, c, err)
		}
	}
	if c, err := f.Fetch(t.Context(), ts.URL+"/pic.png"); err != nil || c.Picture == nil {
		t.Errorf("a picture: %+v %v", c, err)
	}
	for _, path := range []string{"/empty", "/round", "/away", "/missing"} {
		if c, err := f.Fetch(t.Context(), ts.URL+path); err == nil {
			t.Errorf("%s: %+v", path, c)
		}
	}
}

// A browser can ask an Atrium in the cloud to send a link, so that must not reach what is beside it.
func TestOnlyTheInternet(t *testing.T) {
	t.Parallel()
	for _, address := range []string{
		"https://127.0.0.1/", "https://localhost/", "http://10.0.0.1/", "https://[::1]/", "https://169.254.169.254/latest",
		"https://router.lan/", "https://example.com:8443/", "http://example.com:80/", "https://u:p@example.com/", "ftp://example.com/",
	} {
		if _, err := (Fetcher{}).Fetch(t.Context(), address); err == nil {
			t.Error(address)
		}
	}
}
