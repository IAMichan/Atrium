package media

import (
	"bytes"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func newStore(t *testing.T) *Store {
	t.Helper()
	s, err := New(filepath.Join(t.TempDir(), "media"))
	if err != nil {
		t.Fatal(err)
	}
	return s
}

func TestAFileOverTheCapIsRefusedAndStoredMediaIsKept(t *testing.T) {
	s := newStore(t)
	keep, _, err := s.Put(strings.NewReader("already here"))
	if err != nil {
		t.Fatal(err)
	}
	s.SetLimits(10, 0)
	if _, _, err = s.Put(bytes.NewReader(make([]byte, 11))); !errors.Is(err, ErrTooLarge) {
		t.Fatalf("11 bytes with a cap of 10: %v", err)
	}
	if _, _, err = s.Put(bytes.NewReader(make([]byte, 10))); err != nil {
		t.Fatalf("exactly the cap must be fine: %v", err)
	}
	if _, err = s.Read(keep); err != nil {
		t.Fatalf("a refusal removed stored media: %v", err)
	}
	if left, _ := os.ReadDir(filepath.Join(s.dir, "tmp")); len(left) != 0 {
		t.Errorf("a refused file left %d temporary files", len(left))
	}
	// A file on disk is judged by its size before it is read.
	big := filepath.Join(t.TempDir(), "big")
	if err = os.WriteFile(big, make([]byte, 20), 0o600); err != nil {
		t.Fatal(err)
	}
	if _, _, err = s.PutFile(big); !errors.Is(err, ErrTooLarge) {
		t.Errorf("PutFile of 20 bytes with a cap of 10: %v", err)
	}
}

func TestTheNetworksOwnLimitWinsWhenLower(t *testing.T) {
	s := newStore(t)
	if got := s.FileLimit(100 << 20); got != 100<<20 {
		t.Errorf("limit %d, want the network's 100 MB", got)
	}
	if got := s.FileLimit(5 << 30); got != DefaultMaxFile {
		t.Errorf("limit %d, want the global cap when the network allows more", got)
	}
	if got := s.FileLimit(0); got != DefaultMaxFile {
		t.Errorf("limit %d when the network reports none", got)
	}
	if err := s.CheckSize(3<<30, 0); !errors.Is(err, ErrTooLarge) {
		t.Errorf("a reported size of 3 GB: %v", err)
	}
}

func TestADownloadStopsWhenItGrowsPastTheCap(t *testing.T) {
	s := newStore(t)
	var sink bytes.Buffer
	w := s.LimitWriter(&sink, 8)
	if _, err := w.Write([]byte("12345")); err != nil {
		t.Fatal(err)
	}
	_, err := w.Write([]byte("67890"))
	if !errors.Is(err, ErrTooLarge) {
		t.Fatalf("past the cap: %v", err)
	}
	if sink.Len() != 5 {
		t.Errorf("%d bytes written, the over-long chunk must not be", sink.Len())
	}
}

func TestDownloadsStopWhenTheDiskIsAlmostFull(t *testing.T) {
	s := newStore(t)
	free := uint64(1 << 30) // 1 GB, below the 2 GB that is kept
	s.freeFn = func(string) (uint64, bool) { return free, true }
	err := s.CheckRoom(0)
	var r *Refusal
	if !errors.Is(err, ErrLowDisk) || !errors.As(err, &r) || r.Reason != ReasonLowDisk {
		t.Fatalf("1 GB free: %v", err)
	}
	if !strings.Contains(err.Error(), "Free some space") {
		t.Errorf("the message does not say what to do: %q", err)
	}
	free = 3 << 30
	if err = s.CheckRoom(0); err != nil {
		t.Errorf("3 GB free: %v", err)
	}
	if err = s.CheckRoom(2 << 30); !errors.Is(err, ErrLowDisk) {
		t.Errorf("a 2 GB file with 3 GB free would leave 1 GB: %v", err)
	}
	s.freeFn = func(string) (uint64, bool) { return 0, false }
	if err = s.CheckRoom(0); err != nil {
		t.Errorf("free space unknown must not block downloads: %v", err)
	}
}

func TestTheRealDiskCanBeRead(t *testing.T) {
	if free, ok := freeSpace(t.TempDir()); !ok || free == 0 {
		t.Errorf("free space of the disk: %d, %v", free, ok)
	}
}

func TestHuman(t *testing.T) {
	for n, want := range map[int64]string{500: "500 bytes", 1500: "2 kB", 3_000_000: "3 MB", 2 << 30: "2.1 GB"} {
		if got := Human(n); got != want {
			t.Errorf("Human(%d) = %q, want %q", n, got, want)
		}
	}
}
