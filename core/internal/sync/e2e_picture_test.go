package sync_test

import (
	"context"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/IAMichan/atrium/core/internal/syncserver"
)

func TestLeaveAPictureForABrowser(t *testing.T) {
	web := t.TempDir()
	if err := os.WriteFile(filepath.Join(web, "index.html"), nil, 0o600); err != nil {
		t.Fatal(err)
	}
	e := newServer(t, func(c *syncserver.Config) { c.WebDir = web })
	d := newDevice(t, "computer")
	if _, err := d.eng.LeavePicture(context.Background(), []byte("sealed")); err == nil {
		t.Error("it went somewhere without a sign-in")
	}
	signUp(t, e, d)
	name, err := d.eng.LeavePicture(context.Background(), []byte("sealed"))
	if err != nil {
		t.Fatal(err)
	}
	res, err := http.Get(e.url + "/v1/pictures/" + name) //nolint:noctx // a test
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = res.Body.Close() }()
	if body, _ := io.ReadAll(res.Body); strings.TrimSpace(string(body)) != `{"data":"c2VhbGVk"}` {
		t.Errorf("%d %s", res.StatusCode, body)
	}
}
