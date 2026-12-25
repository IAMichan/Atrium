package sync

import (
	"context"
	"errors"

	"github.com/IAMichan/atrium/core/internal/sync/proto"
)

// LeavePicture puts a sealed photo on the sync server, for the notification of a browser, and gives its
// name there. An older server cannot do this.
func (e *Engine) LeavePicture(ctx context.Context, sealed []byte) (string, error) {
	login := e.WebLogin()
	if login == nil {
		return "", errors.New("not signed in")
	}
	var out proto.PictureID
	err := newServer(login.Server, login.Token).do(ctx, "POST", "/v1/pictures", proto.Picture{Data: sealed}, &out)
	return out.ID, err
}
