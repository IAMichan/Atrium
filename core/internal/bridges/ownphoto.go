package bridges

import (
	"context"
	"strings"
	"time"

	"maunium.net/go/mautrix/bridgev2/networkid"

	"github.com/IAMichan/atrium/core/internal/store"
)

// ownPhotoSource is a client whose connector does not tell the user's own profile photo in the state
// of the account, but that can get it. No data means there is no photo.
type ownPhotoSource interface {
	ownPhoto(ctx context.Context) ([]byte, error)
}

const ownPhotoTimeout = time.Minute

// resolveOwnPhoto gets the user's own profile photo on an account that just connected.
func (mx *localMX) resolveOwnPhoto(receiver networkid.UserLoginID) {
	ul := mx.br.GetCachedUserLoginByID(receiver)
	if ul == nil {
		return
	}
	src, ok := ul.Client.(ownPhotoSource)
	if !ok {
		return
	}
	go func() {
		ctx, cancel := context.WithTimeout(mx.log.WithContext(mx.m.ctx), ownPhotoTimeout)
		defer cancel()
		if err := mx.saveOwnPhoto(ctx, receiver, src); err != nil && mx.m.ctx.Err() == nil {
			mx.log.Warn().Err(err).Msg("Could not get the profile photo of an account")
		}
	}()
}

func (mx *localMX) saveOwnPhoto(ctx context.Context, receiver networkid.UserLoginID, src ownPhotoSource) error {
	data, err := src.ownPhoto(ctx)
	if err != nil || len(data) == 0 {
		return err
	}
	uri, _, err := mx.bot.UploadMedia(ctx, "", data, "", "")
	if err != nil {
		return err
	}
	photo := mediaIDFromURI(uri)
	if strings.HasPrefix(photo, refusedPrefix) {
		return nil // too large, or no space left: the photo of before stays
	}
	mx.m.accountMu.Lock()
	defer mx.m.accountMu.Unlock()
	if mx.br.GetCachedUserLoginByID(receiver) == nil {
		return nil // signed out in the meantime
	}
	_, err = mx.m.store.UpsertAccount(ctx, AccountID(mx.network, receiver), store.AccountPatch{
		Network:  mx.network,
		AvatarID: photo,
	})
	return err
}
