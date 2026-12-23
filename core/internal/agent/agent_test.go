package agent

import (
	"context"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func newTestAccess(t *testing.T) (*Access, string) {
	t.Helper()
	dir := t.TempDir()
	exe := filepath.Join(dir, "original")
	if err := os.WriteFile(exe, []byte("v1"), 0o700); err != nil {
		t.Fatal(err)
	}
	return NewAccess(filepath.Join(dir, "agent"), exe), exe
}

func TestAccessIsOffUntilItIsTurnedOnAndStaysOn(t *testing.T) {
	a, exe := newTestAccess(t)
	if err := a.Start("http://127.0.0.1:1"); err != nil {
		t.Fatal(err)
	}
	if a.Enabled() || a.Allows("") {
		t.Fatal("agents have access before the person allowed it")
	}
	if err := a.Set(true, ""); err != nil {
		t.Fatal(err)
	}
	first := a.token
	if !a.Allows(first) || a.Allows("other") {
		t.Fatal("the key is not checked")
	}

	// The next start of the core: still on, with another key and the newer program.
	if err := os.WriteFile(exe, []byte("version 2"), 0o700); err != nil {
		t.Fatal(err)
	}
	b := NewAccess(a.dir, exe)
	if err := b.Start("http://127.0.0.1:2"); err != nil {
		t.Fatal(err)
	}
	if !b.Enabled() || b.Allows(first) {
		t.Error("access did not survive a restart, or the old key still works")
	}
	if raw, _ := os.ReadFile(b.Command()); string(raw) != "version 2" {
		t.Errorf("the program was not updated: %q", raw)
	}

	if err := b.Set(false, ""); err != nil {
		t.Fatal(err)
	}
	if b.Enabled() || b.Allows(b.token) {
		t.Error("still open after it was turned off")
	}
	if _, err := os.Stat(filepath.Join(b.dir, accessFile)); !os.IsNotExist(err) {
		t.Error("the key is still on disk")
	}
}

func TestRequests(t *testing.T) {
	seen := 0
	q := NewRequests(func(Request) { seen++ })
	r, err := q.Add(Request{Action: ActionAdd, Network: "whatsapp"})
	if err != nil {
		t.Fatal(err)
	}
	if again, _ := q.Add(Request{Action: ActionAdd, Network: "whatsapp"}); again.ID != r.ID {
		t.Error("asking twice made two requests")
	}

	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Millisecond)
	defer cancel()
	if got, _ := q.Wait(ctx, r.ID); got.Status != StatusWaiting {
		t.Errorf("status %q before an answer", got.Status)
	}
	go func() {
		_, _ = q.Set(r.ID, StatusAccepted, "")
		_, _ = q.Set(r.ID, StatusDone, "acc1")
	}()
	got, err := q.Wait(context.Background(), r.ID)
	if err != nil || got.Status != StatusDone || got.AccountID != "acc1" {
		t.Errorf("after the answer: %+v %v", got, err)
	}
	if _, err = q.Set(r.ID, StatusDeclined, ""); err != ErrFinished {
		t.Errorf("a finished request changed: %v", err)
	}
	if seen != 3 || len(q.Open()) != 0 {
		t.Errorf("%d events, %d open", seen, len(q.Open()))
	}

	for i := range maxRequests {
		if _, err = q.Add(Request{Action: ActionRemove, Network: "x", AccountID: string(rune('a' + i))}); err != nil {
			t.Fatal(err)
		}
	}
	if _, err = q.Add(Request{Action: ActionAdd, Network: "slack"}); err != ErrTooMany {
		t.Errorf("no limit on open requests: %v", err)
	}
	q.DeclineAll()
	if len(q.Open()) != 0 {
		t.Error("requests are still open")
	}
}

// The Windows core with Signal does not start without its library, so agents need a copy of that
// too, also when the program was copied by a version that forgot it.
func TestTheLibraryOfSignalComesAlong(t *testing.T) {
	from, dir := t.TempDir(), t.TempDir()
	exe := filepath.Join(from, "core")
	for _, name := range []string{exe, filepath.Join(from, signalLibrary)} {
		if err := os.WriteFile(name, []byte("x"), 0o700); err != nil {
			t.Fatal(err)
		}
	}
	a := NewAccess(dir, exe)
	copied := filepath.Join(dir, signalLibrary)
	for range 2 {
		if err := a.installProgram(); err != nil {
			t.Fatal(err)
		}
		if _, err := os.Stat(copied); err != nil {
			t.Fatal(err)
		}
		if err := os.Remove(copied); err != nil {
			t.Fatal(err)
		}
	}
}
