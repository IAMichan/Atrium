// Package snapchat connects Atrium to Snapchat. Snapchat only lets its own apps in, so the official
// web client runs in the background of the desktop app and does the signing in, the encryption and
// the connection. This package reads chats from that page and sends messages through it.
package snapchat

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"sync"

	"go.mau.fi/util/configupgrade"
	"go.mau.fi/util/l10n"
	"maunium.net/go/mautrix/bridgev2"
	"maunium.net/go/mautrix/bridgev2/database"
	"maunium.net/go/mautrix/bridgev2/networkid"
	"maunium.net/go/mautrix/bridgev2/status"

	"github.com/IAMichan/atrium/core/internal/webhost"
)

const (
	NetworkID     = "snapchat"
	FlowIDBrowser = "browser"
)

// Connector implements bridgev2.NetworkConnector.
type Connector struct {
	Host *webhost.Host
	br   *bridgev2.Bridge
}

var _ bridgev2.NetworkConnector = (*Connector)(nil)

// loginMetadata is stored with an account.
type loginMetadata struct {
	// Session names the browser profile in the desktop app that is signed in to this account.
	Session string `json:"session"`
}

// portalMetadata is stored with a chat.
type portalMetadata struct {
	// Synced is the last change of the chat whose messages are in the store.
	Synced int64 `json:"synced,omitempty"`
	// Retention as in pageChat.
	Retention *int64 `json:"retention,omitempty"`
}

func (s *Connector) Init(br *bridgev2.Bridge)    { s.br = br }
func (s *Connector) Start(context.Context) error { return nil }

func (s *Connector) GetName() bridgev2.BridgeName {
	return bridgev2.BridgeName{
		DisplayName: "Snapchat", NetworkURL: "https://www.snapchat.com",
		NetworkID: NetworkID, BeeperBridgeType: NetworkID, DefaultPort: 29399,
	}
}

func (s *Connector) GetDBMetaTypes() database.MetaTypes {
	return database.MetaTypes{
		UserLogin: func() any { return &loginMetadata{} },
		Portal:    func() any { return &portalMetadata{} },
	}
}

func (s *Connector) GetCapabilities() *bridgev2.NetworkGeneralCapabilities {
	return &bridgev2.NetworkGeneralCapabilities{DisappearingMessages: true}
}

func (s *Connector) GetConfig() (string, any, configupgrade.Upgrader) {
	return "", nil, configupgrade.NoopUpgrader
}

func (s *Connector) GetBridgeInfoVersion() (info, capabilities int) { return 1, 1 }

func (s *Connector) LoadUserLogin(_ context.Context, login *bridgev2.UserLogin) error {
	login.Client = newClient(s, login)
	return nil
}

func (s *Connector) GetLoginFlows() []bridgev2.LoginFlow {
	return []bridgev2.LoginFlow{{ID: FlowIDBrowser, Name: l10n.Unlocalized("Sign in on the website")}}
}

func (s *Connector) CreateLogin(_ context.Context, user *bridgev2.User, flowID string) (bridgev2.LoginProcess, error) {
	if flowID != FlowIDBrowser {
		return nil, fmt.Errorf("unknown login flow %q", flowID)
	}
	return &loginProcess{conn: s, user: user, states: make(chan pageState, 16), cancelled: make(chan struct{})}, nil
}

// loginProcess opens the sign-in page of Snapchat and waits until the web client has started.
type loginProcess struct {
	conn        *Connector
	user        *bridgev2.User
	session     string
	unsubscribe func()
	states      chan pageState
	once        sync.Once
	cancelled   chan struct{}
}

var _ bridgev2.LoginProcessDisplayAndWait = (*loginProcess)(nil)

var (
	errWindowClosed = errors.New("the sign-in window was closed before you were signed in")
	errCancelled    = errors.New("signing in was cancelled")
)

func (p *loginProcess) Start(ctx context.Context) (*bridgev2.LoginStep, error) {
	key := make([]byte, 16)
	if _, err := rand.Read(key); err != nil {
		return nil, err
	}
	p.session = hex.EncodeToString(key)
	p.unsubscribe = p.conn.Host.Subscribe(p.session, func(e webhost.Event) {
		var st pageState
		if e.Type != "state" || json.Unmarshal(e.Data, &st) != nil {
			return
		}
		select {
		case p.states <- st:
		case <-p.cancelled:
		}
	})
	if err := p.conn.call(ctx, p.session, "signin", nil, nil); err != nil {
		p.stop()
		return nil, err
	}
	return &bridgev2.LoginStep{
		Type:         bridgev2.LoginStepTypeDisplayAndWait,
		StepID:       "atrium.snapchat.browser",
		Instructions: l10n.Unlocalized("Sign in to Snapchat in the window that opens. It closes by itself when you are done."),
		DisplayAndWaitParams: &bridgev2.LoginDisplayAndWaitParams{
			Type: bridgev2.LoginDisplayTypeNothing, CanCancel: true,
		},
	}, nil
}

// stop ends the attempt and removes the browser profile, unless an account uses it by now.
func (p *loginProcess) stop() {
	p.once.Do(func() {
		close(p.cancelled)
		p.unsubscribe()
		go p.conn.closeSession(p.session)
	})
}

func (p *loginProcess) Cancel() { p.stop() }

func (p *loginProcess) Wait(ctx context.Context) (*bridgev2.LoginStep, error) {
	for {
		select {
		case <-ctx.Done():
			p.stop()
			return nil, ctx.Err()
		case <-p.cancelled:
			return nil, errCancelled
		case st := <-p.states:
			switch {
			case st.Status == statusReady && st.User != nil && st.User.ID != "":
				step, err := p.finish(ctx, st.User)
				if err != nil {
					p.stop()
				}
				return step, err
			case st.Status == statusClosed:
				p.stop()
				return nil, errWindowClosed
			case st.Status == statusError:
				p.stop()
				return nil, errors.New(st.Error)
			}
		}
	}
}

func (p *loginProcess) finish(ctx context.Context, me *pageUser) (*bridgev2.LoginStep, error) {
	id := networkid.UserLoginID(me.ID)
	var old string
	if existing, err := p.conn.br.GetExistingUserLoginByID(ctx, id); err == nil && existing != nil {
		old = existing.Metadata.(*loginMetadata).Session
	}
	name := me.Name
	if name == "" {
		name = me.Username
	}
	ul, err := p.user.NewLogin(ctx, &database.UserLogin{
		ID: id, RemoteName: name,
		RemoteProfile: status.RemoteProfile{Username: me.Username, Name: me.Name},
		Metadata:      &loginMetadata{Session: p.session},
	}, nil)
	if err != nil {
		return nil, err
	}
	// From here on the profile belongs to the account, so cancelling must leave it alone.
	p.once.Do(func() {
		close(p.cancelled)
		p.unsubscribe()
	})
	if old != "" && old != p.session {
		go p.conn.closeSession(old)
	}
	ul.Client.Connect(ul.Log.WithContext(p.conn.br.BackgroundCtx))
	return &bridgev2.LoginStep{
		Type: bridgev2.LoginStepTypeComplete, StepID: "atrium.snapchat.complete",
		CompleteParams: &bridgev2.LoginCompleteParams{UserLoginID: ul.ID, UserLogin: ul},
	}, nil
}

// closeSession closes the page of a session and deletes everything the browser stored for it.
func (s *Connector) closeSession(session string) {
	if err := s.call(context.Background(), session, "close", args{"wipe": true}, nil); err != nil && s.br != nil {
		s.br.Log.Warn().Err(err).Msg("Could not remove a Snapchat session")
	}
}
