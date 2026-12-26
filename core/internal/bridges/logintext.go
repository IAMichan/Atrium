package bridges

import (
	"fmt"

	discord "go.mau.fi/mautrix-discord/pkg/connector"
	linkedin "go.mau.fi/mautrix-linkedin/pkg/connector"
	messenger "go.mau.fi/mautrix-meta/pkg/connector"
	instagram "go.mau.fi/mautrix-meta/pkg/igconnector"
	slack "go.mau.fi/mautrix-slack/pkg/connector"
	teams "go.mau.fi/mautrix-teams/pkg/connector"
	twitter "go.mau.fi/mautrix-twitter/pkg/connector"
	"maunium.net/go/mautrix/bridgev2"

	"github.com/IAMichan/atrium/core/internal/networks"
	"github.com/IAMichan/atrium/core/internal/snapchat"
	"github.com/IAMichan/atrium/core/internal/t3code"
)

// The connectors describe their login methods for people who run a bridge.
// These texts say the same in the words of someone who just wants to chat.

type flowText struct{ name, description string }

var (
	inBrowser = flowText{"Sign in on the website", "Opens the normal sign-in page. Works with two-step verification and passkeys."}
	inAtrium  = flowText{"Username and password", "Type them here. They go straight to the network and are not stored."}
	flowTexts = map[string]flowText{
		"whatsapp/qr":    {"Scan a QR code", "The quickest way: point your phone at the screen."},
		"whatsapp/phone": {"Use a code", "Type a code on your phone. Handy when the camera does not work."},
		"telegram/qr":    {"Scan a QR code", "The quickest way: point your phone at the screen."},
		"telegram/phone": {"Use your phone number", "Telegram sends you a code."},

		"instagram/" + instagram.FlowIDCookies:          inBrowser,
		"instagram/" + instagram.FlowIDWebNative:        inAtrium,
		"instagram/" + instagram.FlowIDAndroidNative:    {"Username and password, another way", "Try this when the other two do not work."},
		"messenger/" + messenger.FlowIDFacebookCookies:  {"Sign in with Facebook", "Opens the normal Facebook sign-in page."},
		"messenger/" + messenger.FlowIDMessengerCookies: {"Sign in with Messenger", "For accounts without a Facebook profile."},
		"linkedin/" + linkedin.FlowIDCookies:            inBrowser,
		"linkedin/" + linkedin.FlowIDPassword:           inAtrium,
		"signal/qr":                                     {"Scan a QR code", "Links this computer to the Signal app on your phone, like Signal Desktop."},
		"slack/" + slack.LoginFlowIDEmail:               {"Use your email address", "Slack sends you a code, often after a captcha. You then pick a workspace."},
		"slack/" + slack.LoginFlowIDAuthToken:           {"Sign in on the website", "Opens the normal Slack sign-in page, also for workspaces with their own, such as Okta."},
		"teams/" + teams.LoginFlowIDAuthCode:            {"Work or school account", "Opens the normal Microsoft sign-in page. Your organisation can see this sign-in and may not allow unofficial apps."},
		"teams/" + teams.LoginFlowIDDeviceCode:          {"Work or school account, with a code", "You type a code in your own browser. Use this for a passkey or security key. Some organisations block it."},
		"teams/" + teams.LoginFlowIDDeviceCodeTenant:    {"Another organisation", "For an organisation where you are a guest, or that is not your default one."},
		"teams/" + teams.LoginFlowIDAuthCodePersonal:    {"Personal account", "For the free Teams, with an Outlook.com, Hotmail or Live address."},
		"teams/" + teams.LoginFlowIDDeviceCodePersonal:  {"Personal account, with a code", "You type a code in your own browser. Use this for a passkey or security key."},
		"twitter/" + twitter.LoginFlowIDCookies:         inBrowser,
		"twitter/" + twitter.LoginFlowIDPassword:        inAtrium,
		"discord/" + discord.LoginFlowIDRemoteAuth:      {"Scan a QR code", "The quickest way: scan it with the Discord app on your phone."},
		"discord/" + discord.LoginFlowIDBrowser:         {"Sign in on the website", "Opens the normal Discord sign-in page. Discord does not allow unofficial apps and can restrict an account for it."},
		"discord/" + discord.LoginFlowIDMachine:         inAtrium,
		"snapchat/" + snapchat.FlowIDBrowser:            {"Sign in on the website", "Opens the normal Snapchat sign-in page. Atrium then keeps Snapchat for Web running in the background. Snapchat does not allow unofficial apps and can restrict an account for it."},
		"gmessages/google":                              {"Sign in with Google", "Then tap the matching emoji on your phone."},
		"gmessages/qr":                                  {"Scan a QR code", "In Google Messages, open Device pairing on your phone."},
		"t3code/" + t3code.FlowIDControl:                {"Read and steer", "Answer agents, stop them and start new ones. Anyone who can use your Atrium can then have agents work on that computer."},
		"t3code/" + t3code.FlowIDRead:                   {"Only read", "See what the agents do and hear when they are done. Atrium gets a key that cannot do more."},
		"bluesky/password":                              {"Use an app password", "Make one in Bluesky under Settings, Privacy and security, App passwords, and allow direct messages."},
	}
)

// describeFlow gives a login method a name and description for the app.
func describeFlow(network string, f bridgev2.LoginFlow) (name, description string) {
	if t, ok := flowTexts[network+"/"+f.ID]; ok {
		return t.name, t.description
	}
	return f.Name.Text, f.Description.Text
}

// describeStep replaces instructions that only make sense outside the app.
func describeStep(network string, s *bridgev2.LoginStep) string {
	name := network
	if n, ok := networks.Get(network); ok {
		name = n.Name
	}
	switch {
	case s.CookiesParams != nil:
		return fmt.Sprintf("Sign in to %s in the window that opens. It closes by itself when you are done.", name)
	case s.DisplayAndWaitParams != nil && s.DisplayAndWaitParams.Type == bridgev2.LoginDisplayTypeQR:
		switch network {
		case "whatsapp":
			return "On your phone, open WhatsApp, go to Settings, then Linked devices, and tap Link a device."
		case "signal":
			return "On your phone, open Signal, go to Settings, then Linked devices, and tap Link a new device."
		case "telegram":
			return "On your phone, open Telegram, go to Settings, then Devices, and tap Link desktop device."
		case "discord":
			return "On your phone, open Discord, tap your photo, then the settings wheel, and tap Scan QR Code."
		case "gmessages":
			return "On your phone, open Google Messages, tap your photo, then Device pairing, and tap QR code scanner."
		}
	case network == "teams" && s.DisplayAndWaitParams != nil:
		return "Open the Microsoft page in your browser, type this code there and sign in. Atrium continues by itself."
	case network == "teams" && s.UserInputParams != nil:
		return "Type the domain of the organisation you want to connect."
	case network == "whatsapp" && s.UserInputParams != nil && s.Instructions.Text == "":
		return "Type the phone number of your WhatsApp account, with the country code."
	}
	return s.Instructions.Text
}
