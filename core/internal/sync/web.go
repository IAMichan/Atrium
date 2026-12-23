package sync

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"

	"github.com/IAMichan/atrium/core/internal/infarisauth"
)

// What the browser access (internal/webaccess) needs of the account.

// States of Status.WebState.
const (
	WebConnecting  = "connecting"
	WebOnline      = "online"
	WebUnsupported = "unsupported" // this sync server has no browser version
)

const (
	metaWebAccess = "web_access"
	metaFollow    = "follow"
	metaChosen    = "follow_chosen"
)

// WebLogin is the sign-in of this computer, as a copy that does not change.
type WebLogin struct {
	Server, Token, UserID, DeviceID, DeviceName string
	DataKey                                     []byte
}

type webState struct {
	state   string
	clients int
}

func (e *Engine) shareLogin() {
	c := e.creds
	if c == nil {
		e.login.Store(nil)
		return
	}
	e.login.Store(&WebLogin{Server: c.Server, Token: c.Token, UserID: c.UserID, DeviceID: c.DeviceID, DeviceName: c.DeviceName,
		DataKey: append([]byte(nil), c.DataKey...)})
}

// WebLogin is nil while nobody is signed in. A new sign-in or key gives another pointer.
func (e *Engine) WebLogin() *WebLogin { return e.login.Load() }

// WebAccess says whether browsers may connect to this computer. It is off until the person
// turns it on here, and goes off again when they sign out.
func (e *Engine) WebAccess() bool { return e.st.meta(metaWebAccess) == "1" }

func (e *Engine) SetWebAccess(on bool) error {
	v := "0"
	if on {
		v = "1"
	}
	if err := e.st.setMeta(metaWebAccess, v); err != nil {
		return err
	}
	e.webState.Store(nil)
	e.publishStatus()
	return nil
}

// SetWebState is how the browser access reports how it goes.
func (e *Engine) SetWebState(state string, clients int) {
	next := webState{state, clients}
	if old := e.webState.Swap(&next); old == nil || *old != next {
		e.publishStatus()
	}
}

// Follow is the other Atrium, always-on or a computer, whose chats the app on this computer shows, instead of the
// ones that are connected here.
type Follow struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

// Following is nil when the app shows the chats of this computer itself.
func (e *Engine) Following() *Follow { return e.follow.Load() }

func (e *Engine) loadFollow() {
	var f Follow
	if json.Unmarshal([]byte(e.st.meta(metaFollow)), &f) == nil && f.ID != "" {
		e.follow.Store(&f)
	} else {
		e.follow.Store(nil)
	}
}

// SourceChosen says whether it was decided where the chats on this computer come from, since it was
// signed in to this account.
func (e *Engine) SourceChosen() bool { return e.Following() != nil || e.st.meta(metaChosen) == "1" }

// SetFollow takes nil to go back to this computer.
func (e *Engine) SetFollow(f *Follow) error {
	raw, err := json.Marshal(f)
	if err != nil {
		return err
	}
	if err = errors.Join(e.st.setMeta(metaChosen, "1"), e.st.setMeta(metaFollow, string(raw))); err != nil {
		return err
	}
	e.loadFollow()
	e.publishStatus()
	return nil
}

// EndSession signs a session out that this device replaced by a newer one.
func EndSession(ctx context.Context, old *WebLogin) {
	_ = newServer(old.Server, old.Token).do(ctx, "POST", "/v1/logout", nil, nil) // best effort
}

// WebHTTP is a client that stays on the host it was sent to, so a redirect cannot take the
// token of this computer elsewhere.
func WebHTTP() *http.Client { return &http.Client{CheckRedirect: infarisauth.SameHost} }
