// Package agent lets an AI agent on this computer manage the accounts in Atrium.
//
// It has three parts: access (an own key, written to a file while the person allows it),
// requests (things an agent asks for and the person answers in the app) and the MCP server
// that agents start as `atriumd mcp`.
package agent

import (
	"crypto/rand"
	"crypto/subtle"
	"encoding/base64"
	"encoding/json"
	"errors"
	"io"
	"os"
	"path/filepath"
	"runtime"
	"sync"
)

const accessFile = "access.json"

// Access is the switch for agents. It is on while its file exists. The key in the file is not the
// API token: it opens the agent routes only, and it is new after every start and every switch.
type Access struct {
	dir string
	exe string // the running core, copied to dir for agents to start

	mu    sync.Mutex
	url   string
	token string
}

type accessData struct {
	URL   string `json:"url"`
	Token string `json:"token"`
}

// NewAccess keeps its files in dir. exe is the program that agents will start.
func NewAccess(dir, exe string) *Access { return &Access{dir: dir, exe: exe} }

// Start tells where the API listens, and opens it for agents again when that was on before.
func (a *Access) Start(url string) error {
	a.mu.Lock()
	defer a.mu.Unlock()
	a.url = url
	if _, err := os.Stat(filepath.Join(a.dir, accessFile)); err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return nil
		}
		return err
	}
	return a.enable()
}

// Set turns access for agents on or off.
func (a *Access) Set(on bool) error {
	a.mu.Lock()
	defer a.mu.Unlock()
	if on {
		if a.token != "" {
			return nil
		}
		return a.enable()
	}
	a.token = ""
	if err := os.Remove(filepath.Join(a.dir, accessFile)); err != nil && !errors.Is(err, os.ErrNotExist) {
		return err
	}
	return nil
}

func (a *Access) enable() error {
	if a.url == "" {
		return errors.New("the API is not listening yet")
	}
	if err := os.MkdirAll(a.dir, 0o700); err != nil {
		return err
	}
	if err := a.installProgram(); err != nil {
		// An older copy still works: it only talks to the API.
		if _, statErr := os.Stat(a.Command()); statErr != nil {
			return err
		}
	}
	b := make([]byte, 32)
	if _, err := rand.Read(b); err != nil {
		return err
	}
	token := base64.RawURLEncoding.EncodeToString(b)
	raw, err := json.Marshal(accessData{URL: a.url, Token: token})
	if err != nil {
		return err
	}
	if err = writeFile(filepath.Join(a.dir, accessFile), raw); err != nil {
		return err
	}
	a.token = token
	return nil
}

func (a *Access) Enabled() bool {
	a.mu.Lock()
	defer a.mu.Unlock()
	return a.token != ""
}

// Allows says whether token is the agent key. Always false while access is off.
func (a *Access) Allows(token string) bool {
	a.mu.Lock()
	defer a.mu.Unlock()
	return a.token != "" && subtle.ConstantTimeCompare([]byte(token), []byte(a.token)) == 1
}

// Command is the program an agent starts, with the argument "mcp".
func (a *Access) Command() string {
	name := "atriumd"
	if runtime.GOOS == "windows" {
		name += ".exe"
	}
	return filepath.Join(a.dir, name)
}

// installProgram copies the core next to the access file. Agents start the copy, because the
// original can move (AppImage, portable) and a program in use would hold up an update on Windows.
func (a *Access) installProgram() error {
	src, err := os.Stat(a.exe)
	if err != nil {
		return err
	}
	dst := a.Command()
	if have, statErr := os.Stat(dst); statErr == nil && have.Size() == src.Size() && have.ModTime().Equal(src.ModTime()) {
		return nil
	}
	tmp := dst + ".new"
	if err = copyFile(a.exe, tmp); err != nil {
		_ = os.Remove(tmp)
		return err
	}
	if err = os.Chtimes(tmp, src.ModTime(), src.ModTime()); err != nil {
		return err
	}
	// Windows cannot replace a program that runs, but it can rename it.
	old := dst + ".old"
	_ = os.Remove(old)
	if err = os.Rename(dst, old); err != nil && !errors.Is(err, os.ErrNotExist) {
		_ = os.Remove(tmp)
		return err
	}
	if err = os.Rename(tmp, dst); err != nil {
		_ = os.Rename(old, dst)
		return err
	}
	_ = os.Remove(old) // fails while it still runs; the next update removes it
	return nil
}

func copyFile(from, to string) error {
	in, err := os.Open(from)
	if err != nil {
		return err
	}
	defer func() { _ = in.Close() }()
	out, err := os.OpenFile(to, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o700)
	if err != nil {
		return err
	}
	if _, err = io.Copy(out, in); err != nil {
		_ = out.Close()
		return err
	}
	return out.Close()
}

// writeFile replaces a file in one step, readable by this user only.
func writeFile(path string, raw []byte) error {
	tmp := path + ".new"
	_ = os.Remove(tmp) // so the mode below is the mode of a new file
	if err := os.WriteFile(tmp, raw, 0o600); err != nil {
		return err
	}
	return os.Rename(tmp, path)
}
