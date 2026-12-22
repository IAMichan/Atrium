package sync

import (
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

const metaWebAccess = "web_access"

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

// WebHTTP is a client that stays on the host it was sent to, so a redirect cannot take the
// token of this computer elsewhere.
func WebHTTP() *http.Client { return &http.Client{CheckRedirect: infarisauth.SameHost} }
