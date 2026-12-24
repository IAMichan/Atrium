package bridges

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"time"

	"github.com/IAMichan/atrium/core/internal/atrest"
	"github.com/IAMichan/atrium/core/internal/model"
	"github.com/IAMichan/atrium/core/internal/store"
)

// This file keeps the sign-ins of the networks sealed on a computer, with a key that the keychain
// protects. A copy of the folder is then of no use on another computer.

var errLocked = errors.New("The sign-in is locked, because the keychain of this computer did not open. Unlock it and start Atrium again")

const (
	lockedMessage = "The sign-in is locked, because the keychain of this computer did not open. Unlock it and start Atrium again."
	lostMessage   = "The key of this sign-in is gone, so it cannot be used any more. Sign in again. Your chats are still here."
)

// readySignIn seals the database of a network when it is not sealed yet, and sees to it that it
// opens. Call it before the network starts. False means that there is no key for it now: it then
// stays off, and the file stays as it is.
func (m *Manager) readySignIn(ctx context.Context, network string) bool {
	if m.Vault != nil {
		return true // the server sealed it before
	}
	open, err := m.sealSignIn(ctx, network, filepath.Join(m.bridgesDir(), network+".db"))
	if err != nil {
		m.log.Error().Err(err).Str("network", network).Msg("The sign-in could not be sealed or opened")
	}
	m.mu.Lock()
	m.locked[network] = !open
	m.mu.Unlock()
	return open
}

func (m *Manager) sealSignIn(ctx context.Context, network, path string) (bool, error) {
	kind, err := atrest.LookDB(path)
	if err != nil {
		return false, err // it is there but cannot be read, so nothing may take its place
	}
	if m.SignIns == nil {
		if kind == atrest.SealedDB {
			return false, m.tell(ctx, network, model.StateUnknown, lockedMessage)
		}
		return true, nil
	}
	if kind != atrest.SealedDB {
		// Without space, or when something holds the file, it stays as it was: being signed in goes
		// first, and the next start tries again.
		return true, m.SignIns.SealDB(ctx, VaultDB(network), path)
	}
	if err = m.SignIns.TryDB(ctx, VaultDB(network), path); !errors.Is(err, atrest.ErrDamaged) {
		return true, err
	}
	// Sealed with a key that is gone. It is kept, in case the key comes back.
	aside := fmt.Sprintf("%s.locked-%d", path, time.Now().UnixMilli())
	for _, end := range []string{"-journal", ""} {
		if err = os.Rename(path+end, aside+end); err != nil && !errors.Is(err, os.ErrNotExist) {
			return false, err
		}
	}
	return true, m.tell(ctx, network, model.StateLoggedOut, lostMessage)
}

// tell puts a message at the accounts of a network.
func (m *Manager) tell(ctx context.Context, network, state, message string) error {
	accounts, err := m.store.ListAccounts(ctx)
	if err != nil {
		return err
	}
	for _, a := range accounts {
		if a.Network == network {
			if _, err = m.store.UpsertAccount(ctx, a.ID, store.AccountPatch{Network: network, State: state, StateMessage: &message}); err != nil {
				return err
			}
		}
	}
	return nil
}

// vaultFor is what the database at path is sealed with, or has to be when there is none yet.
func (m *Manager) vaultFor(path string) (*atrest.Vault, error) {
	if m.Vault != nil || m.SignIns == nil {
		return m.Vault, nil
	}
	kind, err := atrest.LookDB(path)
	if err != nil || kind == atrest.PlainDB {
		return nil, err
	}
	return m.SignIns, nil
}
