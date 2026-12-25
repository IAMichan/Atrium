package syncserver

import (
	"bytes"
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/IAMichan/atrium/core/internal/sync/proto"
)

func TestPicturesForNotifications(t *testing.T) {
	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, "index.html"), nil, 0o600); err != nil {
		t.Fatal(err)
	}
	r := newRig(t, func(c *Config) { c.WebDir = dir })
	m := r.signup("devon")
	leave := func(token string, data []byte) (int, string) {
		code, body := r.do("POST", "/v1/pictures", token, proto.Picture{Data: data})
		var out proto.PictureID
		_ = json.Unmarshal(body, &out)
		return code, out.ID
	}
	largest := bytes.Repeat([]byte{7}, proto.MaxPicture)
	code, id := leave(m.tok, largest)
	if code != 200 || len(id) < 20 {
		t.Fatalf("leave: %d %q", code, id)
	}
	// The service worker of a browser has no sign-in.
	code, body := r.do("GET", "/v1/pictures/"+id, "", nil)
	var got proto.Picture
	if _ = json.Unmarshal(body, &got); code != 200 || !bytes.Equal(got.Data, largest) {
		t.Errorf("get: %d, %d bytes", code, len(got.Data))
	}
	for what, c := range map[string]struct {
		token string
		data  []byte
		want  int
	}{
		"a stranger": {"", []byte("x"), 401}, "a browser": {r.browser(m).tok, []byte("x"), 403},
		"too large": {m.tok, append(largest, 7), 400}, "nothing": {m.tok, nil, 400},
	} {
		if code, _ := leave(c.token, c.data); code != c.want {
			t.Errorf("%s: %d, want %d", what, code, c.want)
		}
	}
	if code, _ := r.do("GET", "/v1/pictures/unknown", "", nil); code != 404 {
		t.Errorf("unknown: %d", code)
	}
	r.clk.add(pictureFor)
	if code, _ := r.do("GET", "/v1/pictures/"+id, "", nil); code != 404 {
		t.Errorf("after its time: %d", code)
	}
}

func TestPicturesMakePlace(t *testing.T) {
	var p pictures
	now := time.Now()
	large := make([]byte, proto.MaxPicture)
	other := p.put("other", large, now)
	first := p.put("me", large, now)
	var last string
	for range picturesUser / len(large) {
		last = p.put("me", large, now)
	}
	if p.get(first, now) != nil || p.get(last, now) == nil || p.get(other, now) == nil {
		t.Error("an account only takes the place of its own")
	}
	for i := range picturesAll / len(large) {
		last = p.put(string(rune('a'+i)), large, now)
	}
	if p.get(other, now) != nil || p.get(last, now) == nil || len(p.list) != picturesAll/len(large) {
		t.Errorf("%d are left", len(p.list))
	}
	if p.sweep(now.Add(pictureFor)); len(p.list) != 0 {
		t.Errorf("%d are left after their time", len(p.list))
	}
}
