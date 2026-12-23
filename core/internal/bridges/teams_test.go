package bridges

import (
	"context"
	"errors"
	"net/url"
	"regexp"
	"strings"
	"testing"

	"github.com/rs/zerolog"
	teams "go.mau.fi/mautrix-teams/pkg/connector"
	"go.mau.fi/mautrix-teams/pkg/msteams"
	"maunium.net/go/mautrix/bridgev2"
	"maunium.net/go/mautrix/bridgev2/database"
	"maunium.net/go/mautrix/bridgev2/networkid"
	"maunium.net/go/mautrix/event"
)

func newTeams(t *testing.T) *teamsConnector {
	t.Helper()
	for _, c := range registry {
		if c.Network == "teams" {
			nc, err := c.New()
			if err != nil {
				t.Fatal(err)
			}
			return nc.(*teamsConnector)
		}
	}
	t.Fatal("no Teams connector")
	return nil
}

func TestTeamsConfig(t *testing.T) {
	cfg := newTeams(t).Config
	if cfg.Calls.STUNServer != "" || cfg.Calls.ElementCall || cfg.Calls.PostTranscripts() {
		t.Fatalf("calls are not off: %+v", cfg.Calls)
	}
	if !cfg.SyncChannels || cfg.DisplaynameTemplate == "" {
		t.Fatal("the overrides replaced the rest of the config")
	}
}

// The window has to open the real sign-in page and stop at the address that the connector accepts.
func TestTeamsBrowserLogin(t *testing.T) {
	ctx := context.Background()
	user := &bridgev2.User{Log: zerolog.Nop()}
	for _, flow := range []string{teams.LoginFlowIDAuthCode, teams.LoginFlowIDAuthCodePersonal} {
		proc, err := newTeams(t).CreateLogin(ctx, user, flow)
		if err != nil {
			t.Fatal(err)
		}
		step, err := proc.Start(ctx)
		if err != nil {
			t.Fatal(err)
		}
		if step.Type != bridgev2.LoginStepTypeCookies || step.CookiesParams == nil {
			t.Fatalf("%s: not a step for the window: %+v", flow, step)
		}
		page, err := url.Parse(step.CookiesParams.URL)
		if err != nil || page.Host != "login.microsoftonline.com" {
			t.Fatalf("%s: wrong page %q", flow, step.CookiesParams.URL)
		}
		q := page.Query()
		if q.Get("state") == "" || len(q.Get("state")) != 64 || q.Get("code_challenge_method") != "S256" {
			t.Fatalf("%s: the address was cut: %q", flow, step.CookiesParams.URL)
		}
		done := regexp.MustCompile(step.CookiesParams.WaitForURLPattern)
		if !done.MatchString(q.Get("redirect_uri")+"?code=x") || done.MatchString(step.CookiesParams.URL) {
			t.Fatalf("%s: the window stops at the wrong page", flow)
		}

		// A sign-in that Microsoft stopped, and one that belongs to another attempt.
		submit := proc.(bridgev2.LoginProcessCookies)
		_, err = submit.SubmitCookies(ctx, map[string]string{teamsRedirectField: q.Get("redirect_uri") + "?error=access_denied&error_description=AADSTS65004"})
		if err == nil || !strings.Contains(err.Error(), "AADSTS65004") {
			t.Fatalf("%s: %v", flow, err)
		}
		_, err = submit.SubmitCookies(ctx, map[string]string{teamsRedirectField: q.Get("redirect_uri") + "?code=x&state=other"})
		if err == nil || strings.Contains(err.Error(), "paste") {
			t.Fatalf("%s: %v", flow, err)
		}
	}
}

func TestTeamsOrganisationIsADomain(t *testing.T) {
	ctx := context.Background()
	proc, err := newTeams(t).CreateLogin(ctx, &bridgev2.User{Log: zerolog.Nop()}, teams.LoginFlowIDDeviceCodeTenant)
	if err != nil {
		t.Fatal(err)
	}
	if step, err := proc.Start(ctx); err != nil || step.UserInputParams == nil {
		t.Fatalf("no form: %v", err)
	}
	for _, bad := range []string{"", "../common", "a/b", "contoso.com?x=1"} {
		if _, err := proc.(bridgev2.LoginProcessUserInput).SubmitUserInput(ctx, map[string]string{"tenant": bad}); err == nil {
			t.Errorf("%q was accepted", bad)
		}
	}
}

func TestTeamsCodePage(t *testing.T) {
	for text, want := range map[string]string{
		"Open https://login.microsoft.com/device in a browser":  "https://login.microsoft.com/device",
		"Open https://www.microsoft.com/link in a browser":      "https://www.microsoft.com/link",
		"Open https://microsoft.com.example.org/x in a browser": "",
		"Open the page": "",
	} {
		if got := teamsCodePage(text); got != want {
			t.Errorf("%q: got %q", text, got)
		}
	}
}

func TestTeamsLoginErrors(t *testing.T) {
	if teamsLoginError(nil) != nil {
		t.Fatal("made an error out of nothing")
	}
	if err := teamsLoginError(msteams.ErrDeviceCodeDeclined); errors.Is(err, msteams.ErrDeviceCodeDeclined) {
		t.Fatal("the connector's own words came through")
	}
}

func TestTeamsFeatures(t *testing.T) {
	from := &event.RoomFeatures{Thread: event.CapLevelFullySupported}
	group := teamsFeatures(from, "19:abc@thread.v2")
	if !group.Reply.Partial() || group.Thread.Partial() || !group.TypingNotifications || !group.ReadReceipts {
		t.Errorf("group: %+v", group)
	}
	channel := teamsFeatures(from, "19:abc@thread.tacv2")
	if channel.Reply.Partial() || !channel.Thread.Partial() {
		t.Errorf("channel: %+v", channel)
	}
	if from.TypingNotifications {
		t.Error("changed the features that all chats share")
	}
}

func TestTeamsChannelTitle(t *testing.T) {
	portal := func(id, name string, parent *bridgev2.Portal) *bridgev2.Portal {
		return &bridgev2.Portal{Portal: &database.Portal{PortalKey: networkid.PortalKey{ID: networkid.PortalID(id)}, Name: name}, Parent: parent}
	}
	team := portal("team:1", "Marketing", nil)
	if got := teamsChannelTitle(portal("19:a@thread.tacv2", "General", team)); got != "General · Marketing" {
		t.Error(got)
	}
	if got := teamsChannelTitle(portal("19:a@thread.tacv2", "General", nil)); got != "General" {
		t.Error(got)
	}
}

// After sleep every account reconnects. A Teams client that was disconnected stays off for good, so
// there must be a new one.
func TestTeamsGetsANewClientOnReconnect(t *testing.T) {
	for _, c := range registry {
		if c.Network == "teams" && !c.Renew {
			t.Fatal("a Teams account would stay offline after sleep")
		}
	}
	net := &fakeNetwork{}
	m, _, first, account := startConnector(t, Connector{Network: "signal", Renew: true, New: func() (bridgev2.NetworkConnector, error) { return net, nil }}, net)
	if err := m.Reconnect(context.Background(), account); err != nil {
		t.Fatal(err)
	}
	eventually(t, "a new client", func() (bool, bool) {
		_, ul, err := m.findLogin(context.Background(), account)
		return true, err == nil && ul.Client != bridgev2.NetworkAPI(first) && ul.Client.IsLoggedIn()
	})
}
