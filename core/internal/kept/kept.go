// Package kept encrypts the files of messages that are gone from their chat but kept, once nothing
// else shows them, and removes the files of messages of which nothing is kept. The store encrypts
// what the messages said itself.
package kept

import (
	"context"
	"maps"
	"sync"
	"sync/atomic"
	"time"

	"github.com/rs/zerolog"

	"github.com/IAMichan/atrium/core/internal/media"
	"github.com/IAMichan/atrium/core/internal/store"
	"github.com/IAMichan/atrium/core/internal/vault"
)

// Keeper works in the background: a deletion does not wait for a video to be encrypted.
type Keeper struct {
	Log   zerolog.Logger
	Store *store.Store
	Media *media.Store
	wake  chan struct{}
	// forgot is set when a file may have to go.
	forgot atomic.Bool
	mu     sync.Mutex
	// dropped has the files that have to go unless something else shows them, and since when.
	dropped map[string]time.Time
}

// Start connects the store, the files and the key. The files of messages from before, or from when
// the program ended halfway, are done first.
func Start(ctx context.Context, log zerolog.Logger, st *store.Store, md *media.Store, v *vault.Vault) {
	k := &Keeper{Log: log, Store: st, Media: md, wake: make(chan struct{}, 1), dropped: map[string]time.Time{}}
	md.SetVault(v)
	st.SetKeep(store.Keep{Vault: v, Changed: k.changed, Dropped: k.drop, Failed: func(err error) {
		log.Warn().Err(err).Msg("A deleted message was not kept, because it could not be encrypted")
	}})
	k.changed(true)
	go k.run(ctx)
}

func (k *Keeper) changed(forgotten bool) {
	if forgotten {
		k.forgot.Store(true)
	}
	select {
	case k.wake <- struct{}{}:
	default:
	}
}

func (k *Keeper) drop(media []string) {
	k.mu.Lock()
	for _, id := range media {
		k.dropped[id] = time.Now()
	}
	k.mu.Unlock()
	k.changed(true)
}

func (k *Keeper) run(ctx context.Context) {
	for {
		select {
		case <-ctx.Done():
			return
		case <-k.wake:
		}
		select { // several at once, such as a cleared chat, are one round
		case <-ctx.Done():
			return
		case <-time.After(time.Second):
		}
		if err := k.Sweep(ctx); err != nil && ctx.Err() == nil {
			k.Log.Warn().Err(err).Msg("Could not encrypt or remove the files of deleted messages")
			// On Windows a file cannot be removed while the app shows it.
			time.AfterFunc(time.Minute, func() { k.changed(true) })
		}
	}
}

// Sweep encrypts what has to be encrypted now, and removes the files that no message has any more.
func (k *Keeper) Sweep(ctx context.Context) error {
	ids, err := k.Store.KeptMedia(ctx, k.Media.Plain)
	if err != nil {
		return err
	}
	for _, id := range ids {
		if serr := k.Media.Seal(id); serr != nil {
			err = serr // the next one may work
		}
	}
	if k.forgot.Swap(false) {
		if rerr := k.remove(ctx); err == nil {
			err = rerr
		}
	}
	if serr := k.Store.Scrub(ctx); err == nil {
		err = serr
	}
	return err
}

func (k *Keeper) remove(ctx context.Context) error {
	k.mu.Lock()
	dropped := maps.Clone(k.dropped)
	k.mu.Unlock()
	unused, err := k.Store.UnusedMedia(ctx)
	if err != nil {
		return err
	}
	var failed error
	stay := map[string]bool{}
	for _, m := range unused {
		if k.Media.Plain(m.ID) { // one in clear may belong to a message that comes in now
			at, ok := dropped[m.ID]
			if !ok || !k.Media.OlderThan(m.ID, time.Since(at)) {
				continue
			}
		} else if !k.Media.Sealed(m.ID) {
			continue
		}
		if err = k.Media.Remove(m.ID); err == nil {
			err = k.Store.DeleteMediaMeta(ctx, m.ID)
		}
		if err != nil { // the next one may work
			failed, stay[m.ID] = err, true
		}
	}
	k.mu.Lock()
	defer k.mu.Unlock()
	for id, at := range dropped {
		if !stay[id] && k.dropped[id].Equal(at) {
			delete(k.dropped, id)
		}
	}
	return failed
}
