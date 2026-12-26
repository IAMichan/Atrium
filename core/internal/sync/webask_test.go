package sync

import (
	"testing"
	"time"
)

func TestTheQuestionForMailEnds(t *testing.T) {
	t.Parallel()
	now := time.Now()
	e := &Engine{Options: Options{Now: func() time.Time { return now }}}
	e.login.Store(&WebLogin{UserID: "a"})
	expect := func(want string) {
		t.Helper()
		if got := e.WebMailAsk(); got != want {
			t.Fatalf("got %q, want %q", got, want)
		}
	}
	e.webAsk.Store(&webAsk{user: "a", until: now.Add(askOpen)})
	expect(AskWaiting)
	e.login.Store(&WebLogin{UserID: "b"})
	expect(AskNone) // it was asked in another account
	e.login.Store(&WebLogin{UserID: "a"})
	now = now.Add(askOpen)
	expect(AskNone)

	e.webAsk.Store(&webAsk{user: "a", until: now.Add(askOpen)})
	e.DenyWebMail()
	expect(AskDenied)
	now = now.Add(askQuiet)
	expect(AskNone)
}
