package tempdir

import (
	"os"
	"path/filepath"
	"runtime"
	"testing"
)

func TestPrivate(t *testing.T) {
	root := t.TempDir()
	t.Setenv("TMPDIR", root)
	t.Setenv("TMP", root)
	first, err := Private("a")
	if err != nil || first != filepath.Join(root, "a") {
		t.Fatal(first, err)
	}
	if again, err := Private("a"); err != nil || again != first {
		t.Errorf("another one: %s %v", again, err)
	}
	if runtime.GOOS == "windows" {
		return
	}
	other := t.TempDir()
	if err = os.Symlink(other, filepath.Join(root, "link")); err != nil {
		t.Fatal(err)
	}
	if err = os.Mkdir(filepath.Join(root, "open"), 0o700); err != nil {
		t.Fatal(err)
	}
	if err = os.Chmod(filepath.Join(root, "open"), 0o777); err != nil {
		t.Fatal(err)
	}
	for _, name := range []string{"link", "open"} {
		dir, err := Private(name)
		if err != nil || dir == filepath.Join(root, name) {
			t.Errorf("%s: %s %v", name, dir, err)
			continue
		}
		if info, err := os.Lstat(dir); err != nil || !info.IsDir() || info.Mode().Perm() != 0o700 {
			t.Errorf("%s: %v %v", name, info, err)
		}
	}
}
