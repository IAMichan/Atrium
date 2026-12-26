// Package t3code shows the threads of T3 Code, where coding agents work, as chats, and lets the
// person steer the agents from there. It talks to the server of T3 Code the way its own apps do:
// on this computer, in the own network, or over T3 Connect.
package t3code

import (
	"context"
	"errors"
	"fmt"
	"net/url"
	"slices"
	"strings"

	"go.mau.fi/util/configupgrade"
	"go.mau.fi/util/l10n"
	"maunium.net/go/mautrix/bridgev2"
	"maunium.net/go/mautrix/bridgev2/database"
	"maunium.net/go/mautrix/bridgev2/networkid"
	"maunium.net/go/mautrix/bridgev2/status"

	"github.com/IAMichan/atrium/core/internal/model"
)

const (
	NetworkID     = "t3code"
	FlowIDControl = "control"
	FlowIDRead    = "read"
)

// Connector implements bridgev2.NetworkConnector.
type Connector struct {
	// Server is set where Atrium runs on a server, which may only reach the internet.
	Server bool
	// Changed hears that something changed in what Status tells about a chat.
	Changed func(*bridgev2.Portal)
	br      *bridgev2.Bridge
}

var _ bridgev2.NetworkConnector = (*Connector)(nil)

// loginMetadata is stored with an account.
type loginMetadata struct {
	credentials
}

// portalMetadata is stored with a chat.
type portalMetadata struct {
	// Read is what happened in the thread when its messages were read last, see shellThread.moment.
	Read string `json:"read,omitempty"`
	// Away and Pinned are how T3 Code had the thread, so that only a change there changes the chat.
	Away    bool  `json:"away,omitempty"`
	Pinned  bool  `json:"pinned,omitempty"`
	Visited int64 `json:"visited,omitempty"`
	// Queue says that a message waits its turn while the agent works, instead of steering it.
	Queue bool `json:"queue,omitempty"`
}

func (s *Connector) Init(br *bridgev2.Bridge)    { s.br = br }
func (s *Connector) Start(context.Context) error { return nil }

func (s *Connector) GetName() bridgev2.BridgeName {
	return bridgev2.BridgeName{
		DisplayName: "T3 Code", NetworkURL: "https://t3.codes",
		NetworkID: NetworkID, BeeperBridgeType: NetworkID, DefaultPort: 29400,
	}
}

func (s *Connector) GetDBMetaTypes() database.MetaTypes {
	return database.MetaTypes{
		UserLogin: func() any { return &loginMetadata{} },
		Portal:    func() any { return &portalMetadata{} },
	}
}

func (s *Connector) GetCapabilities() *bridgev2.NetworkGeneralCapabilities {
	return &bridgev2.NetworkGeneralCapabilities{}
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
	return []bridgev2.LoginFlow{
		{ID: FlowIDControl, Name: l10n.Unlocalized("Read and steer")},
		{ID: FlowIDRead, Name: l10n.Unlocalized("Only read")},
	}
}

func (s *Connector) CreateLogin(_ context.Context, user *bridgev2.User, flowID string) (bridgev2.LoginProcess, error) {
	scopes := scopeRead + " " + scopeControl
	switch flowID {
	case FlowIDControl:
	case FlowIDRead:
		scopes = scopeRead
	default:
		return nil, fmt.Errorf("unknown login flow %q", flowID)
	}
	return &loginProcess{conn: s, user: user, scopes: scopes}, nil
}

type loginProcess struct {
	conn   *Connector
	user   *bridgev2.User
	scopes string
}

var _ bridgev2.LoginProcessUserInput = (*loginProcess)(nil)

func (p *loginProcess) Cancel() {}

func (p *loginProcess) Start(context.Context) (*bridgev2.LoginStep, error) {
	step := "atrium.t3code.pair"
	if p.scopes == scopeRead {
		step += ".read" // the app then asks T3 Code for a code that cannot do more
	}
	return &bridgev2.LoginStep{
		Type:         bridgev2.LoginStepTypeUserInput,
		StepID:       step,
		Instructions: l10n.Unlocalized("In T3 Code, open Settings, then Connections, and make a pairing link. With T3 Connect on, Atrium can reach your computer from anywhere."),
		UserInputParams: &bridgev2.LoginUserInputParams{Fields: []bridgev2.LoginInputDataField{
			{Type: bridgev2.LoginInputFieldTypeURL, ID: "address", Name: l10n.Unlocalized("Address or pairing link")},
			{Type: bridgev2.LoginInputFieldTypeToken, ID: "code", Name: l10n.Unlocalized("Pairing code"), Optional: true, Description: l10n.Unlocalized("Not needed when the link has it.")},
		}},
	}, nil
}

// target reads what a person can paste: an address with a code, or one of the links of T3 Code.
func target(address, code string) (*url.URL, string, error) {
	address, code = strings.TrimSpace(address), strings.TrimSpace(code)
	if !strings.Contains(address, "://") {
		address = "https://" + address
	}
	u, err := url.Parse(address)
	if err != nil || u.Host == "" {
		return nil, "", errors.New("this is not an address")
	}
	params := u.Query()
	if hash, err := url.ParseQuery(u.Fragment); err == nil {
		for k, v := range hash {
			params[k] = v
		}
	}
	if inner := params.Get("pairingUrl"); inner != "" { // t3code://…?pairingUrl=…
		return target(inner, code)
	}
	if code == "" {
		code = strings.TrimSpace(params.Get("token"))
	}
	if host := params.Get("host"); host != "" { // the page of T3 Code that opens the app
		return target(host, code)
	}
	if code == "" {
		return nil, "", errors.New("the pairing code is missing")
	}
	return &url.URL{Scheme: u.Scheme, Host: u.Host, User: u.User}, code, nil
}

func (p *loginProcess) SubmitUserInput(ctx context.Context, input map[string]string) (*bridgev2.LoginStep, error) {
	u, code, err := target(input["address"], input["code"])
	if err != nil {
		return nil, err
	}
	if err = checkAddress(u, p.conn.Server); err != nil {
		return nil, err
	}
	key, err := newKey()
	if err != nil {
		return nil, err
	}
	l := &link{client: httpClient(p.conn.Server), server: p.conn.Server, cred: credentials{Address: u.String(), Key: key, Scopes: p.scopes}}
	env, err := l.environment(ctx)
	if err != nil {
		return nil, err
	}
	if err = l.exchange(ctx, code, typePairing); err != nil {
		if errors.Is(err, errSignedOut) {
			return nil, errors.New("T3 Code did not accept the code. A code works once, and only for a few minutes: make a new one")
		}
		return nil, err
	}
	name := firstOf(env.Label, "T3 Code")
	ul, err := p.user.NewLogin(ctx, &database.UserLogin{
		ID: networkid.UserLoginID(env.ID), RemoteName: name, RemoteProfile: status.RemoteProfile{Name: name},
		Metadata: &loginMetadata{l.cred},
	}, nil)
	if err != nil {
		return nil, err
	}
	ul.Client.Connect(ul.Log.WithContext(p.conn.br.BackgroundCtx))
	return &bridgev2.LoginStep{
		Type: bridgev2.LoginStepTypeComplete, StepID: "atrium.t3code.complete",
		CompleteParams: &bridgev2.LoginCompleteParams{UserLoginID: ul.ID, UserLogin: ul},
	}, nil
}

// Agents is what the rest of Atrium can ask an account of this network, next to what every network can.
type Agents interface {
	Status(ctx context.Context, portal *bridgev2.Portal) (*model.Coder, error)
	Act(ctx context.Context, portal *bridgev2.Portal, a model.CoderAction) error
	Choices(ctx context.Context) (*model.CoderChoices, error)
	// Launch starts an agent and gives the key of its chat, which is made in the background.
	Launch(ctx context.Context, in model.CoderStart) (networkid.PortalKey, error)
	// Chat waits for that chat.
	Chat(ctx context.Context, key networkid.PortalKey) (*bridgev2.Portal, error)
	// PutAway settles a thread, or takes it back.
	PutAway(ctx context.Context, portal *bridgev2.Portal, away bool) error
}

func (c credentials) can(scope string) bool { return slices.Contains(strings.Fields(c.Scopes), scope) }
