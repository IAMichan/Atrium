package main

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/coder/websocket"
)

func TestConnectionLimits(t *testing.T) {
	ts := httptest.NewUnstartedServer(nil)
	ts.Config = newHTTP(t.Context(), "", http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/slow":
			time.Sleep(400 * time.Millisecond)
		case "/socket":
			c, err := websocket.Accept(w, r, nil)
			if err != nil {
				return
			}
			time.Sleep(400 * time.Millisecond)
			_ = c.Write(r.Context(), websocket.MessageText, []byte("still here"))
			_ = c.CloseNow()
		}
	}))
	if ts.Config.WriteTimeout == 0 {
		t.Fatal("an answer that nobody reads would stay for ever")
	}
	ts.Config.WriteTimeout = 200 * time.Millisecond
	ts.Start()
	defer ts.Close()

	if res, err := http.Get(ts.URL + "/slow"); err == nil {
		_ = res.Body.Close()
		t.Error("an answer after the limit still came")
	}
	c, _, err := websocket.Dial(t.Context(), ts.URL+"/socket", nil)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = c.CloseNow() }()
	if _, b, err := c.Read(t.Context()); err != nil || string(b) != "still here" {
		t.Errorf("the limit ended a WebSocket: %q %v", b, err)
	}

	req, _ := http.NewRequest("GET", ts.URL, nil)
	req.Header.Set("X-Large", strings.Repeat("a", 200<<10))
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	_ = res.Body.Close()
	if res.StatusCode != http.StatusRequestHeaderFieldsTooLarge {
		t.Errorf("large headers gave %d", res.StatusCode)
	}
}
