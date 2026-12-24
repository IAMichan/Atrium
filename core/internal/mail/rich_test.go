package mail

import (
	"encoding/base64"
	"strings"
	"testing"

	"github.com/emersion/go-imap/v2"
)

func TestAMailWithFormatting(t *testing.T) {
	s := open(t, t.TempDir())
	p := startProvider(t, modern...)
	data := logo(t)
	picture := "data:image/png;base64," + base64.StdEncoding.EncodeToString(data)
	m := p.add(t, s)
	written := `<div style="color:red" onclick="x()"><b>Hello</b> Ann</div><script>x()</script><img src="` + picture + `" width="40"><img src="` + picture + `">` +
		`<div id="Signature" data-x="1">Alex</div><img src="` + noPixel + `" ` + laterSrc + `="https://example.com/a.png">`
	c, err := s.compose(t.Context(), Outgoing{MailboxID: m.ID, To: []Address{{Email: "x@example.com"}}, Text: "Hello Ann", HTML: written}, false)
	if err != nil {
		t.Fatal(err)
	}
	got := parse(c.raw)
	if strings.TrimSpace(got.text) != "Hello Ann" || len(got.files) != 1 || strings.Count(got.html, "cid:"+got.files[0].CID) != 2 {
		t.Errorf("%q %+v %s", got.text, got.files, got.html)
	}
	for _, has := range []string{`color:red`, "<b>Hello</b>", `id="Signature"`, `src="https://example.com/a.png"`} {
		if !strings.Contains(got.html, has) {
			t.Errorf("no %s in %s", has, got.html)
		}
	}
	for _, not := range []string{"script", "onclick", "data-", "data:"} {
		if strings.Contains(got.html, not) {
			t.Errorf("%s is in %s", not, got.html)
		}
	}
}

func TestTheOldMailInTheEditor(t *testing.T) {
	s := open(t, t.TempDir())
	p := startProvider(t, modern...)
	page := `<html><head><style>p{color:blue}</style></head><body><p onclick="x()">Hi</p><img src="cid:logo@x"><img src="https://example.com/track.png"></body></html>`
	p.deliver(t, "INBOX", sentMail("Ann <ann@example.com>", "One", page, logo(t)), imap.FlagSeen)
	p.add(t, s)
	var id string
	eventually(t, "the mail", func() bool {
		l, err := s.List(t.Context(), Query{})
		if err != nil || len(l.Messages) == 0 {
			return false
		}
		id = l.Messages[0].ID
		return true
	})
	got, err := s.EditHTML(t.Context(), id)
	if err != nil {
		t.Fatal(err)
	}
	for _, has := range []string{"<style>p{color:blue}</style>", "<p>Hi</p>", `src="data:image/png;base64,`, laterSrc + `="https://example.com/track.png"`} {
		if !strings.Contains(got, has) {
			t.Errorf("no %s in %s", has, got)
		}
	}
	for _, not := range []string{"onclick", "cid:", ` src="https:`, "<body"} {
		if strings.Contains(got, not) {
			t.Errorf("%s is in %s", not, got)
		}
	}
}
