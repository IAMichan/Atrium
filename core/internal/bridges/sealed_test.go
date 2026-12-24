package bridges

import (
	"bytes"
	"context"
	"os"
	"path/filepath"
	"testing"

	"github.com/rs/zerolog"
	_ "modernc.org/sqlite"

	"github.com/IAMichan/atrium/core/internal/atrest"
	"github.com/IAMichan/atrium/core/internal/model"
)

func newVault(t *testing.T) *atrest.Vault {
	t.Helper()
	v, err := atrest.New(atrest.NewKey())
	if err != nil {
		t.Fatal(err)
	}
	return v
}

func isPlain(t *testing.T, path string) bool {
	t.Helper()
	raw, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	return bytes.HasPrefix(raw, []byte("SQLite format 3"))
}

func TestSignInsAreSealedOnAComputer(t *testing.T) {
	m, st, _, account := startFake(t)
	ctx := context.Background()
	path := filepath.Join(m.bridgesDir(), "signal.db")
	next := func(v *atrest.Vault) *Manager {
		n := NewManager(zerolog.Nop(), st, m.media, m.dataDir)
		n.SignIns = v
		if err := n.Start(ctx); err != nil {
			t.Fatal(err)
		}
		n.waitStarted("signal")
		return n
	}
	end := func(n *Manager) {
		n.Hold("signal")
		if err := n.closed("signal"); err != nil {
			t.Fatal(err)
		}
	}
	state := func() *model.Account {
		a, err := st.GetAccount(ctx, account)
		if err != nil {
			t.Fatal(err)
		}
		return a
	}
	end(m)

	// The first start with a key seals it, and the sign-in still works; so does the next one.
	v := newVault(t)
	for range 2 {
		n := next(v)
		if _, _, err := n.findLogin(ctx, account); err != nil {
			t.Fatal("the sign-in is gone", err)
		}
		// A backup is sealed with its own password, so what goes in is not.
		to := t.TempDir()
		if err := n.Snapshot(ctx, to); err != nil {
			t.Fatal(err)
		}
		if !isPlain(t, filepath.Join(to, "bridges", "signal.db")) {
			t.Error("the copy for a backup only opens on this computer")
		}
		end(n)
		if isPlain(t, path) {
			t.Fatal("it is not sealed")
		}
	}
	before, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}

	// Without the key it stays off, and nothing takes its place.
	n := next(nil)
	if _, err = n.net("signal"); err == nil {
		t.Error("it is on without its key")
	}
	if a := state(); a.State != model.StateUnknown || a.StateMessage != lockedMessage {
		t.Errorf("%+v", a)
	}
	end(n)
	if now, _ := os.ReadFile(path); !bytes.Equal(before, now) {
		t.Fatal("the locked file changed")
	}

	// When the key is there again, so is the sign-in.
	n = next(v)
	if _, _, err = n.findLogin(ctx, account); err != nil {
		t.Fatal(err)
	}
	end(n)

	// With another key it can only be done again. The old one is kept.
	n = next(newVault(t))
	if _, err = n.net("signal"); err != nil {
		t.Error("nobody can sign in again", err)
	}
	if a := state(); a.State != model.StateLoggedOut || a.StateMessage != lostMessage {
		t.Errorf("%+v", a)
	}
	end(n)
	kept, _ := filepath.Glob(path + ".locked-*[0-9]") // without a journal
	if len(kept) != 1 {
		t.Fatalf("%v", kept)
	}
	if old, _ := os.ReadFile(kept[0]); bytes.Equal(old, nil) || isPlain(t, kept[0]) {
		t.Error("the old sign-in is not kept as it was")
	}
}

func TestASignInThatCannotBeSealedStillWorks(t *testing.T) {
	m, st, _, account := startFake(t)
	ctx := context.Background()
	m.Hold("signal")
	if err := m.closed("signal"); err != nil {
		t.Fatal(err)
	}
	// A folder in the place of the new file, as when the disk refuses it.
	path := filepath.Join(m.bridgesDir(), "signal.db")
	if err := os.MkdirAll(filepath.Join(path+".sealing", "x"), 0o700); err != nil {
		t.Fatal(err)
	}
	n := NewManager(zerolog.Nop(), st, m.media, m.dataDir)
	n.SignIns = newVault(t)
	if err := n.Start(ctx); err != nil {
		t.Fatal(err)
	}
	if _, _, err := n.findLogin(ctx, account); err != nil {
		t.Error(err)
	}
	n.Stop()
	if !isPlain(t, path) {
		t.Error("it is sealed")
	}
}
