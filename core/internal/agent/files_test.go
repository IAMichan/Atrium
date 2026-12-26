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
	c := &client{dir: filepath.Join(home, "data", "agent")}
	opens(t, c, home, map[string]bool{
		"plan.pdf": true, ".t3/worktrees/a/notes.md": true, ".sshd-notes/a.txt": true, "database.txt": true, ".claude/plans/a.md": true,
		".ssh/id_ed25519": false, ".SSH/config": false, ".aws/credentials": false, ".netrc": false, ".config/gh/hosts.yml": false,
		"AppData/Roaming/GitHub CLI/hosts.yml": false, ".claude/.credentials.json": false,
		"data/atrium.db": false, "data/agent/access.json": false,
	})
	link := filepath.Join(home, "holiday.jpg")
	if err := os.Symlink(filepath.Join(home, ".ssh", "id_ed25519"), link); err != nil {
		t.Skip(err)
	}
	if f, _, err := c.openFile(link); err == nil {
		_ = f.Close()
		t.Error("a link to a key was opened")
	}
}

func TestTheFolderOfTheAppIsNotSent(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	t.Setenv("USERPROFILE", home)
	opens(t, &client{dir: filepath.Join(home, "config", "Atrium", "core", "agent")}, home, map[string]bool{
		"config/Atrium/Partitions/mail-1/Network/Cookies": false, "config/Atrium/secrets.json": false,
		"config/Atrium/core/atrium.db": false, "config/other/a.txt": true,
	})
	// A data folder that somebody chose in the home folder does not close everything there.
	opens(t, &client{dir: filepath.Join(home, "core", "agent")}, home, map[string]bool{"core/atrium.db": false, "plan.pdf": true})
}

// A home folder can be a link, such as to another disk.
func TestAHomeFolderThatIsALink(t *testing.T) {
	home := filepath.Join(t.TempDir(), "home")
	if err := os.Symlink(t.TempDir(), home); err != nil {
		t.Skip(err)
	}
	t.Setenv("HOME", home)
	t.Setenv("USERPROFILE", home)
	opens(t, &client{dir: filepath.Join(home, "core", "agent")}, home, map[string]bool{"core/atrium.db": false, "plan.pdf": true, ".ssh/id_ed25519": false})
}

// opens makes files in home and checks which of them can be sent.
func opens(t *testing.T, c *client, home string, files map[string]bool) {
	t.Helper()
	for name, ok := range files {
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
}
