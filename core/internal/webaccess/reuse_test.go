package webaccess_test

import (
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

// The app uses one connection for many requests. An answer that comes before the end of the body
// was sent on may not break the next request on it.
func TestFollowingKeepsTheConnectionGood(t *testing.T) {
	t.Parallel()
	mux := http.NewServeMux()
	// Like the real API, which stops reading at the end of the JSON.
	mux.HandleFunc("POST /send", func(w http.ResponseWriter, r *http.Request) {
		_, _ = io.ReadFull(r.Body, make([]byte, 2))
		_, _ = io.WriteString(w, "{}")
	})
	_, _, c, _ := follow(t, mux)
	broken := 0
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Context().Err() != nil {
			broken++
		}
		if err := c.Forward(w, r); err != nil {
			http.Error(w, err.Error(), http.StatusServiceUnavailable)
		}
	}))
	t.Cleanup(ts.Close)
	for _, size := range []int{2, 48 << 10} { // the last one is exactly one piece
		for range 300 {
			res, err := ts.Client().Post(ts.URL+"/send", "application/json", strings.NewReader(strings.Repeat("x", size)))
			if err != nil {
				t.Fatal(err)
			}
			out, _ := io.ReadAll(res.Body)
			_ = res.Body.Close()
			if res.StatusCode != http.StatusOK || string(out) != "{}" {
				t.Fatalf("%d bytes: %d %q, %d requests began cancelled", size, res.StatusCode, out, broken)
			}
		}
	}
}
