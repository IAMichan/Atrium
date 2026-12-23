package sync

import (
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"os"
	"strings"
	"time"

	"github.com/zalando/go-keyring"

	"github.com/IAMichan/atrium/core/internal/sync/crypt"
	"github.com/IAMichan/atrium/core/internal/vault"
)

// How the sign-in of this computer is kept. The data key in it opens everything the account
// syncs, so a copy of the folder (a backup, a stolen disk) must not be enough to get it:
//
//   - on Windows the file is sealed with DPAPI;
//   - elsewhere it is sealed with a random key that is in the keychain of the system;
//   - an Atrium in the cloud seals it with the key of its folder (internal/vault);
//   - without a keychain (a server, some window managers) only the mode of the file protects it.
const (
	dpapiPrefix     = "ATRIUMDPAPI1:"
	keychainPrefix  = "ATRIUMKEYCHAIN1:" // then the name of the key in the keychain, ":" and the sealed JSON
	keychainService = "Atrium account"
)

const (
	// keychainWait is how long the keychain may take: on Linux it can wait for a person to unlock it.
	keychainWait = 45 * time.Second
	// startWait is shorter, because the app waits for it when it starts.
	startWait = 10 * time.Second
	// unlockTries is how often it is asked again after that. Each time can show a window.
	unlockTries = 3
)

// errLocked says that there is a sign-in, but that the keychain did not give its key now.
var errLocked = errors.New("sync: the keychain did not give the key of the sign-in")

// keeper reads and writes the sign-in of one folder. It is used by one goroutine at a time.
type keeper struct {
	dir      string
	dpapi    bool
	keychain bool
	wait     time.Duration
	vault    *vault.Vault // of an Atrium in the cloud; nil elsewhere
	// The key in the keychain, once it was read or made.
	name string
	key  []byte
}

// newKeeper is for a folder. An Atrium on a server passes false: its keychain, if any, is not
// there when it starts by itself.
func newKeeper(dir string, keychain bool) *keeper {
	return &keeper{dir: dir, dpapi: hasDPAPI, keychain: keychain && !hasDPAPI, wait: keychainWait}
}

func (k *keeper) ask(fn func() (string, error)) (string, error) {
	type result struct {
		value string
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
	case <-time.After(k.wait):
		return "", errors.New("the keychain did not answer")
	}
}

// load gives nil without an error when nobody is signed in, or the file is of no use here.
func (k *keeper) load() (*Credentials, error) {
	b, err := os.ReadFile(credPath(k.dir))
	if errors.Is(err, os.ErrNotExist) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	plain := false
	switch s := strings.TrimSpace(string(b)); {
	case vault.IsSealed(b):
		if b, err = k.vault.Open(credName, b); err != nil {
			return nil, err
		}
	case strings.HasPrefix(s, dpapiPrefix):
		raw, err := base64.StdEncoding.DecodeString(s[len(dpapiPrefix):])
		if err == nil {
			b, err = unprotect(raw)
		}
		if err != nil {
			return nil, nil // another user or computer, or damaged: act as signed out
		}
	case strings.HasPrefix(s, keychainPrefix):
		name, sealed, _ := strings.Cut(s[len(keychainPrefix):], ":")
		raw, err := base64.StdEncoding.DecodeString(sealed)
		if err != nil || name == "" {
			return nil, nil
		}
		if err = k.fetch(name); errors.Is(err, keyring.ErrNotFound) {
			return nil, nil // a copy from another computer
		} else if err != nil {
			return nil, errLocked
		}
		if b, err = crypt.OpenLocal(k.key, name, raw); err != nil {
			return nil, nil
		}
	default:
		plain = true
	}
	var c Credentials
	if err = json.Unmarshal(b, &c); err != nil || len(c.DataKey) != 32 || c.Token == "" {
		return nil, nil // damaged: act as signed out rather than crash
	}
	if plain && (k.dpapi || k.keychain) {
		_ = k.save(&c) // from an older version, or from when there was no keychain
	}
	return &c, nil
}

// fetch reads a key from the keychain.
func (k *keeper) fetch(name string) error {
	if k.name == name && k.key != nil {
		return nil
	}
	v, err := k.ask(func() (string, error) { return keyring.Get(keychainService, name) })
	if err != nil {
		return err
	}
	key, err := base64.StdEncoding.DecodeString(v)
	if err != nil || len(key) != 32 {
		return keyring.ErrNotFound
	}
	k.name, k.key = name, key
	return nil
}

// ready makes sure that there is a key in the keychain, and that it can be read back.
func (k *keeper) ready() bool {
	if !k.keychain {
		return false
	}
	if k.key != nil {
		return true
	}
	name, value := hex.EncodeToString(crypt.Random(8)), base64.StdEncoding.EncodeToString(crypt.Random(32))
	if _, err := k.ask(func() (string, error) { return "", keyring.Set(keychainService, name, value) }); err != nil {
		return false
	}
	return k.fetch(name) == nil
}

func (k *keeper) save(c *Credentials) error {
	b, err := json.Marshal(c)
	if err != nil {
		return err
	}
	switch {
	case k.vault != nil:
		b = k.vault.Seal(credName, b)
	case k.dpapi:
		sealed, err := protect(b)
		if err != nil {
			return err
		}
		b = []byte(dpapiPrefix + base64.StdEncoding.EncodeToString(sealed))
	case k.ready():
		b = []byte(keychainPrefix + k.name + ":" + base64.StdEncoding.EncodeToString(crypt.SealLocal(k.key, k.name, b)))
	}
	tmp := credPath(k.dir) + ".tmp"
	_ = os.Remove(tmp) // so the mode below is the mode of a new file
	if err = os.WriteFile(tmp, b, 0o600); err != nil {
		return err
	}
	return os.Rename(tmp, credPath(k.dir))
}

// forget removes the sign-in. Without the key in the keychain an old copy of the file is of no use.
func (k *keeper) forget() {
	_ = os.Remove(credPath(k.dir))
	if name := k.name; name != "" {
		_, _ = k.ask(func() (string, error) { return "", keyring.Delete(keychainService, name) })
	}
	k.name, k.key = "", nil
}
