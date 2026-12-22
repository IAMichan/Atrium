package sync

import (
	"context"
	"errors"
	"strings"
	"time"

	"github.com/IAMichan/atrium/core/internal/infarisauth"
	"github.com/IAMichan/atrium/core/internal/sync/crypt"
	"github.com/IAMichan/atrium/core/internal/sync/proto"
)

// Signing in with a code by email (Infaris Auth), on servers that ask for it. The code
// proves whose account it is. It cannot open the data: a new account gets a recovery key
// that takes the place of the password, and another computer needs that key or the
// approval of one that is signed in.

var errPasswordless = &APIError{Status: 422, Code: "no_password", Message: "This account has no password. Confirm your email address instead."}

func (c *Credentials) infaris() bool { return strings.HasPrefix(c.User, proto.InfarisPrefix) }

// identity is one person on their way in. It lives in memory only.
type identity struct {
	base  string
	auth  *infarisauth.Client
	flow  *infarisauth.Flow
	token string // set once the code was right
	user  string
}

func (i *identity) server() *server {
	s := newServer(i.base, "")
	s.identity = i.token
	return s
}

// Method is how a server wants people to sign in.
type Method struct {
	Method string `json:"method"`
	Server string `json:"server"` // the address as it is used
	Invite bool   `json:"invite"` // a new account needs a code of the server's owner
	// Open says that anybody may make an account at the sign-in service.
	Open bool `json:"open"`
	// Passwords says that some accounts there still have a name and a password.
	Passwords bool `json:"passwords"`
}

func (e *Engine) authInfo(ctx context.Context, serverURL string) (string, proto.AuthInfo, error) {
	var info proto.AuthInfo
	base, err := NormalizeServer(serverURL)
	if err != nil {
		return "", info, err
	}
	err = newServer(base, "").do(ctx, "GET", "/v1/auth", nil, &info)
	var ae *APIError
	if errors.As(err, &ae) && ae.Status == 404 {
		// A sync server from before Infaris Auth.
		return base, proto.AuthInfo{Method: proto.MethodPassword, Invite: true}, nil
	}
	if err == nil && info.Method != proto.MethodPassword && info.Method != proto.MethodInfaris {
		err = errors.New("This server signs people in in a way this version of Atrium does not know. Update Atrium.")
	}
	return base, info, err
}

// Method asks a server how people sign in there.
func (e *Engine) Method(ctx context.Context, serverURL string) (Method, error) {
	base, info, err := e.authInfo(ctx, serverURL)
	if err != nil {
		return Method{}, err
	}
	m := Method{Method: info.Method, Server: base, Invite: info.Invite, Open: true, Passwords: info.Passwords}
	if info.Method == proto.MethodInfaris {
		c, err := infarisauth.NewClient(info.URL, info.Key)
		if err != nil {
			return Method{}, errBadProject
		}
		set, err := c.Settings(ctx)
		if err != nil {
			return Method{}, identityErr(err)
		}
		m.Open = set.AllowSignups
	}
	return m, nil
}

var errBadProject = errors.New("The sign-in service of this server is not set up right. Ask its owner.")

// CodeSent says what the person can expect.
type CodeSent struct {
	Email      string `json:"email"`
	CodeLength int    `json:"code_length"`
	ExpiresIn  int    `json:"expires_in"`
}

// EmailStart mails a code. Asking again replaces the one before.
func (e *Engine) EmailStart(ctx context.Context, serverURL, email string) (CodeSent, error) {
	email = strings.ToLower(strings.TrimSpace(email))
	if at := strings.LastIndexByte(email, '@'); at < 1 || at == len(email)-1 || strings.ContainsAny(email, " \t\r\n") {
		return CodeSent{}, errors.New("That does not look like an email address")
	}
	base, info, err := e.authInfo(ctx, serverURL)
	if err != nil {
		return CodeSent{}, err
	}
	if info.Method != proto.MethodInfaris {
		return CodeSent{}, errors.New("This server signs people in with a password")
	}
	c, err := infarisauth.NewClient(info.URL, info.Key)
	if err != nil {
		return CodeSent{}, errBadProject
	}
	flow, err := c.SendCode(ctx, email, "en")
	if err != nil {
		return CodeSent{}, identityErr(err)
	}
	e.dropIdentity()
	e.idMu.Lock()
	e.id = &identity{base: base, auth: c, flow: flow}
	e.idMu.Unlock()
	return CodeSent{Email: email, CodeLength: flow.CodeLength, ExpiresIn: flow.ExpiresIn}, nil
}

// EmailVerify checks the code and says whether there is an account already.
func (e *Engine) EmailVerify(ctx context.Context, code string) (exists bool, err error) {
	e.idMu.Lock()
	id := e.id
	e.idMu.Unlock()
	if id == nil {
		return false, errNoIdentity
	}
	next := *id
	// When only the last step failed, the code is spent but the token is still good.
	if next.token == "" {
		if next.token, err = id.auth.Verify(ctx, id.flow, strings.TrimSpace(code)); err != nil {
			var ae *infarisauth.Error
			if errors.As(err, &ae) && ae.Status < 500 && ae.Status != 429 {
				return false, &APIError{Status: 422, Code: "wrong_email_code", Message: "That code is not right, or it is too old. Check it, or ask for a new one."}
			}
			return false, identityErr(err)
		}
		e.swapIdentity(id, &next)
		id = &next
	}
	var who proto.IdentityResponse
	if err = next.server().do(ctx, "POST", "/v1/identity", nil, &who); err != nil {
		return false, err
	}
	if !strings.HasPrefix(who.User, proto.InfarisPrefix) {
		return false, errBadProject
	}
	done := next
	done.user = who.User
	if !e.swapIdentity(id, &done) {
		return false, errNoIdentity
	}
	return who.Exists, nil
}

// swapIdentity replaces old, unless another sign-in was started meanwhile.
func (e *Engine) swapIdentity(old, next *identity) bool {
	e.idMu.Lock()
	defer e.idMu.Unlock()
	if e.id != old {
		return false
	}
	e.id = next
	return true
}

var errNoIdentity = &APIError{Status: 422, Code: "identity_needed", Message: "Confirm your email address first"}

// known is the person whose code was right.
func (e *Engine) known() (*identity, error) {
	e.idMu.Lock()
	defer e.idMu.Unlock()
	if e.id == nil || e.id.user == "" {
		return nil, errNoIdentity
	}
	return e.id, nil
}

// dropIdentity forgets the token and ends its session at Infaris Auth.
func (e *Engine) dropIdentity() {
	e.idMu.Lock()
	id := e.id
	e.id = nil
	e.idMu.Unlock()
	if id != nil && id.token != "" {
		go func() {
			ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
			defer cancel()
			_ = id.auth.SignOut(ctx, id.token) // it ends by itself too
		}()
	}
}

// asker is who a request without a session comes from: the person who confirmed an
// address when user is empty, otherwise the account name on that server.
func (e *Engine) asker(serverURL, user string) (srv *server, name, email string, err error) {
	if strings.TrimSpace(user) == "" {
		id, err := e.known()
		if err != nil {
			return nil, "", "", err
		}
		return id.server(), id.user, id.flow.Email, nil
	}
	base, err := NormalizeServer(serverURL)
	if err != nil {
		return nil, "", "", err
	}
	return newServer(base, ""), crypt.NormalizeUser(user), "", nil
}

// EmailCreate makes the account of the confirmed address and signs this device in. The
// recovery key is returned once.
func (e *Engine) EmailCreate(ctx context.Context, invite, deviceName string) (string, error) {
	id, err := e.known()
	if err != nil {
		return "", err
	}
	rk := crypt.NewRecoveryKey()
	key, err := e.signUp(ctx, id.server(), id.user, id.flow.Email, rk.Format(), rk, invite, deviceName)
	if err != nil {
		return "", err
	}
	e.dropIdentity()
	return key, nil
}

// EmailUnlock signs this device in to the account of the confirmed address.
func (e *Engine) EmailUnlock(ctx context.Context, recoveryKey, deviceName string) error {
	rk, err := crypt.ParseRecoveryKey(recoveryKey)
	if err != nil {
		return errors.New("That recovery key has a typo. Check it against the one you saved.")
	}
	id, err := e.known()
	if err != nil {
		return err
	}
	err = e.signIn(ctx, id.server(), id.user, id.flow.Email, rk.Format(), deviceName)
	if isCode(err, "unauthorized") {
		return &APIError{Status: 422, Code: "wrong_key", Message: "That is not the current recovery key of this account"}
	}
	if err != nil {
		return err
	}
	// Whoever types the key has it saved. Only the reminder depends on this.
	_ = e.ConfirmRecoveryKey(ctx)
	e.dropIdentity()
	return nil
}

// identityErr puts an answer of Infaris Auth in the words the rest of sync uses.
func identityErr(err error) error {
	var ae *infarisauth.Error
	switch {
	case errors.As(err, &ae) && ae.Status == 429:
		return &APIError{Status: 429, Code: "rate_limited", Message: "Too many attempts. Wait a minute and try again."}
	case errors.As(err, &ae) && ae.Status < 500:
		// The service answers in the language of its project, so its own words are not shown.
		return &APIError{Status: 422, Code: "auth_refused", Message: "The sign-in service did not accept this (" + ae.Code + "). Ask the owner of the server."}
	case errors.Is(err, infarisauth.ErrSecondFactor):
		return &APIError{Status: 422, Code: "second_step", Message: "This account asks for a second step, which Atrium cannot do yet."}
	case errors.Is(err, context.Canceled):
		return err
	}
	return &APIError{Status: 503, Code: "auth_unavailable", Message: "Cannot reach the sign-in service. Try again in a moment."}
}
