package agent

import (
	"os"
	"path/filepath"
	"testing"
)

func TestKeysAndPasswordsAreNotSent(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	t.Setenv("USERPROFILE", home)
	data := filepath.Join(home, "data")
	c := &client{dir: filepath.Join(data, "agent")}
	for name, ok := range map[string]bool{
		"plan.pdf": true, ".t3/worktrees/a/notes.md": true, ".sshd-notes/a.txt": true, "database.txt": true,
		".ssh/id_ed25519": false, ".SSH/config": false, ".aws/credentials": false, ".netrc": false, ".config/gh/hosts.yml": false,
		"data/atrium.db": false, "data/agent/access.json": false,
	} {
		path := filepath.Join(home, filepath.FromSlash(name))
		if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, []byte("x"), 0o600); err != nil {
			t.Fatal(err)
		}
		f, _, err := c.openFile(path)
		if err == nil {
			_ = f.Close()
		}
		if (err == nil) != ok {
			t.Errorf("%s: %v", name, err)
		}
	}
	link := filepath.Join(home, "holiday.jpg")
	if err := os.Symlink(filepath.Join(home, ".ssh", "id_ed25519"), link); err != nil {
		t.Skip(err)
	}
	if f, _, err := c.openFile(link); err == nil {
		_ = f.Close()
		t.Error("a link to a key was opened")
	}
}
