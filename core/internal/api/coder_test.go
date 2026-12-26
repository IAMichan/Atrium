package api_test

import (
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/IAMichan/atrium/core/internal/api"
	"github.com/IAMichan/atrium/core/internal/model"
)

// A browser elsewhere may see what the agents on a normal computer do, and never have them work.
func TestOnlyReadsAgentsFromABrowser(t *testing.T) {
	t.Parallel()
	for name, always := range map[string]bool{"a computer": false, "always on": true} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			srv := newDemo(t, nil, func(o *api.Options) { o.AlwaysOn = always })
			here, away := httptest.NewServer(srv.Handler()), httptest.NewServer(srv.Remote())
			t.Cleanup(here.Close)
			t.Cleanup(away.Close)
			var list struct{ Chats []model.Chat }
			call(t, here, "GET", "/v1/chats?network=t3code", nil, &list)
			if len(list.Chats) == 0 {
				t.Fatal("the demo has no agents")
			}
			chat := "/v1/chats/" + list.Chats[0].ID
			account := "/v1/accounts/" + list.Chats[0].AccountID + "/coder"
			var c model.Coder
			if code := call(t, away, "GET", chat+"/coder", nil, &c); code != 200 || c.Control != always {
				t.Errorf("reading gave %d and control %v", code, c.Control)
			}
			want := func(ok int) int {
				if always {
					return ok
				}
				return http.StatusForbidden
			}
			start := map[string]any{
				"project": "notes", "text": "Hi", "access": "auto", "client_txn_id": "x1",
				"model": map[string]any{"provider": "claude", "model": "large"},
			}
			for _, x := range []struct {
				path string
				body any
				code int
			}{
				{chat + "/coder", map[string]any{"do": "stop"}, 200},
				{chat + "/messages", map[string]any{"text": "Go on", "client_txn_id": "x2"}, 200},
				{account, start, 200},
				{chat + "/scheduled", map[string]any{"text": "Go on", "client_txn_id": "x3", "send_at": time.Now().Add(time.Hour).UnixMilli()}, 200},
			} {
				if code := call(t, away, "POST", x.path, x.body, nil); code != want(x.code) {
					t.Errorf("POST %s gave %d, not %d", x.path, code, want(x.code))
				}
			}
			// What only makes sense at the computer itself is never open to a browser.
			if code := call(t, away, "POST", "/v1/t3code/pair", map[string]any{}, nil); code != http.StatusForbidden {
				t.Errorf("a browser got a code: %d", code)
			}
			if code := call(t, here, "POST", chat+"/coder", map[string]any{"do": "stop"}, &c); code != 200 || c.Status != model.CoderStopped {
				t.Errorf("stopping at the computer gave %d, %s", code, c.Status)
			}
		})
	}
}
