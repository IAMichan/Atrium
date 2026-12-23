package mail

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"sync"
	"time"

	"github.com/zalando/go-keyring"
)

const keyringService = "Atrium mail"

// Where a password is.
const (
	inKeychain = "keychain"
	inFile     = "file"
)

// secrets keeps the passwords of the mailboxes in the keychain of the system. A computer without
// one (a Linux server, some window managers) gets a file that only this user can read, the way the
// networks keep their sessions. The app says which of the two it is.
type secrets struct {
	file string
	mu   sync.Mutex
}

// keychain runs a call to the keychain. It can hang: on Linux it waits for a person to unlock it.
func keychain[T any](fn func() (T, error)) (T, error) {
	type result struct {
		value T
		err   error
	}
	done := make(chan result, 1)
	go func() {
		v, err := fn()
		done <- result{v, err}
	}()
	select {
	case r := <-done:
		return r.value, r.err
	case <-time.After(45 * time.Second):
		var none T
		return none, errors.New("the keychain did not answer")
	}
}

func (s *secrets) read() map[string]string {
	out := map[string]string{}
	if raw, err := os.ReadFile(s.file); err == nil {
		_ = json.Unmarshal(raw, &out)
	}
	return out
}

func (s *secrets) write(all map[string]string) error {
	if len(all) == 0 {
		if err := os.Remove(s.file); err != nil && !errors.Is(err, os.ErrNotExist) {
			return err
		}
		return nil
	}
	raw, err := json.Marshal(all)
	if err != nil {
		return err
	}
	tmp := filepath.Join(filepath.Dir(s.file), "."+filepath.Base(s.file)+".new")
	_ = os.Remove(tmp) // so the mode below is the mode of a new file
	if err = os.WriteFile(tmp, raw, 0o600); err != nil {
		return err
	}
	return os.Rename(tmp, s.file)
}

// set stores a password and says where it went.
func (s *secrets) set(id, password string) (string, error) {
	_, err := keychain(func() (struct{}, error) { return struct{}{}, keyring.Set(keyringService, id, password) })
	s.mu.Lock()
	defer s.mu.Unlock()
	all := s.read()
	if err == nil {
		if _, had := all[id]; had {
			delete(all, id)
			return inKeychain, s.write(all)
		}
		return inKeychain, nil
	}
	all[id] = password
	return inFile, s.write(all)
}

func (s *secrets) get(id, where string) (string, error) {
	if where == inFile {
		s.mu.Lock()
		defer s.mu.Unlock()
		if v := s.read()[id]; v != "" {
			return v, nil
		}
		return "", keyring.ErrNotFound
	}
	return keychain(func() (string, error) { return keyring.Get(keyringService, id) })
}

func (s *secrets) remove(id, where string) error {
	if where == inFile {
		s.mu.Lock()
		defer s.mu.Unlock()
		all := s.read()
		delete(all, id)
		return s.write(all)
	}
	if where == "" {
		return nil
	}
	_, err := keychain(func() (struct{}, error) { return struct{}{}, keyring.Delete(keyringService, id) })
	if errors.Is(err, keyring.ErrNotFound) {
		return nil
	}
	return err
}
