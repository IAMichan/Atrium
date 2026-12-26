package t3code

import (
	"net/url"
	"testing"
	"time"
)

func TestRich(t *testing.T) {
	for in, want := range map[string]string{
		"plain":                                   "plain",
		"# Title #\nText":                         "<strong>Title</strong><br>Text",
		"- a\n  - **b**\n- [x] c":                 "• a<br>\u00a0\u00a0• <strong>b</strong><br>☑ c",
		"1. one\n2. two":                          "1. one<br>2. two",
		"```go\na < b\n```\nafter":                "<pre><code>a &lt; b</code></pre>after",
		"| a | b |\n|---|---|":                    "<pre>| a | b |\n|---|---|</pre>",
		"> said\n> twice\nme":                     "<blockquote>said<br>twice</blockquote>me",
		"use `*x*` and *y*, not 2*3*4":            "use <code>*x*</code> and <em>y</em>, not 2*3*4",
		"[site](https://a.b/c?d=1&e) <b>":         `<a href="https://a.b/c?d=1&amp;e">site</a> &lt;b&gt;`,
		"[main.go](/src/main.go:3) https://x.nl.": `main.go <a href="https://x.nl">https://x.nl</a>.`,
		"some_file_name and _this_":               "some_file_name and <em>this</em>",
		`[x](javascript:alert(1))`:                "x)",
	} {
		if got := rich(in); got != want {
			t.Errorf("rich(%q)\n got %q\nwant %q", in, got, want)
		}
	}
}

func TestTarget(t *testing.T) {
	for _, c := range []struct{ address, code, host, want string }{
		{"pc.t3coderelay.com", " ABC ", "https://pc.t3coderelay.com", "ABC"},
		{"http://127.0.0.1:3773/pair#token=ABC", "", "http://127.0.0.1:3773", "ABC"},
		{"https://app.t3.codes/pair?host=https%3A%2F%2Fpc.example.com#token=ABC", "", "https://pc.example.com", "ABC"},
		{"t3code://pair?pairingUrl=http%3A%2F%2F192.168.1.2%3A3773%2Fpair%23token%3DABC", "", "http://192.168.1.2:3773", "ABC"},
	} {
		u, code, err := target(c.address, c.code)
		if err != nil || u.String() != c.host || code != c.want {
			t.Errorf("target(%q, %q) = %v, %q, %v", c.address, c.code, u, code, err)
		}
	}
	if _, _, err := target("pc.example.com", ""); err == nil {
		t.Error("an address without a code was accepted")
	}
}

func TestAddresses(t *testing.T) {
	for _, c := range []struct {
		address      string
		here, server bool
	}{
		{"https://pc.t3coderelay.com", true, true},
		{"http://127.0.0.1:3773", true, false},
		{"http://192.168.1.2:3773", true, false},
		{"http://100.101.102.103:3773", true, false},
		{"http://example.com", false, false},
		{"https://127.0.0.1:3773", true, false},
		{"https://10.0.0.1", true, false},
		{"ftp://example.com", false, false},
		{"https://me:pw@example.com", false, false},
	} {
		u, _ := url.Parse(c.address)
		if got := checkAddress(u, false) == nil; got != c.here {
			t.Errorf("%s on a computer: %v", c.address, got)
		}
		if got := checkAddress(u, true) == nil; got != c.server {
			t.Errorf("%s on a server: %v", c.address, got)
		}
	}
}

func TestTextInPieces(t *testing.T) {
	p := &projection{Messages: []message{{ID: "m", Text: "Hé 👍", Streaming: true}}}
	piece := func(at int, text string, done bool) (bool, bool) {
		return p.apply(&threadItem{Kind: "text-delta", Target: "message", ID: "m", Offset: at, Chunk: text, Done: done})
	}
	if _, ok := piece(5, " ok", true); !ok || p.Messages[0].Text != "Hé 👍 ok" || p.Messages[0].Streaming {
		t.Errorf("got %+v", p.Messages[0])
	}
	if _, ok := piece(20, "later", false); ok {
		t.Error("a missing piece was not noticed")
	}
}

func TestOnlyOpenThreads(t *testing.T) {
	now := time.Now()
	before, after := now.Add(-time.Minute), now.Add(time.Minute)
	for name, c := range map[string]struct {
		t    shellThread
		want bool
	}{
		"done":      {shellThread{Status: "completed"}, true},
		"settled":   {shellThread{Settled: "settled"}, false},
		"kept open": {shellThread{Settled: "active"}, true},
		"archived":  {shellThread{ArchivedAt: &before}, false},
		"snoozed":   {shellThread{SnoozedUntil: &after}, false},
		"woke up":   {shellThread{SnoozedUntil: &before}, true},
	} {
		if c.t.open(now) != c.want {
			t.Errorf("%s: %v", name, !c.want)
		}
	}
}

func TestWaitsForTheTextOfARequest(t *testing.T) {
	p := &projection{Requests: []runtimeRequest{{ID: "r1", Kind: "command", Status: "pending"}}}
	p.Requests[0].Capability.Type = "live"
	if got := lines(p, &shellThread{}); len(got) != 0 {
		t.Fatalf("said something before the text was there: %+v", got)
	}
	if d := detailOf(p); d.request != nil {
		t.Fatalf("request without a text: %+v", d.request)
	}
	p.Items = []turnItem{{ID: "i1", Type: "approval_request", Request: "r1", Prompt: "rm made.txt"}}
	d := detailOf(p)
	if d.request == nil || d.request.Kind != "approval" || d.request.Prompt != "rm made.txt" || len(d.request.Decisions) != 3 {
		t.Fatalf("got %+v", d.request)
	}
	if got := lines(p, &shellThread{}); len(got) != 1 || !got[0].asks {
		t.Fatalf("got %+v", got)
	}
	// This kind has no text of its own, and can only be done in T3 Code.
	p = &projection{Requests: []runtimeRequest{{ID: "r2", Kind: "auth_refresh", Status: "pending"}}}
	if d := detailOf(p); d.request == nil || d.request.Kind != "elsewhere" {
		t.Fatalf("got %+v", d.request)
	}
}
