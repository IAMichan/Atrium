package proto

// Atrium in the cloud: a service that runs an always-on Atrium for an account. See docs/cloud.md.

// CloudAction is what the proof for a session of the cloud is made for.
const CloudAction = "cloud-session"

// States of CloudStatus.
const (
	CloudOff      = "off"
	CloudOn       = "on"
	CloudStopped  = "stopped"  // signed out, or from before a new key: turning it on again goes on with the same chats
	CloudDeleting = "deleting" // turned off; the networks are signed out and the chats removed
)

// CloudStatus is what the service says about the account that asks.
type CloudStatus struct {
	State    string `json:"state"`
	DeviceID string `json:"device_id,omitempty"`
	// Full says that it takes no new accounts now.
	Full bool `json:"full,omitempty"`
}

// CloudOnRequest gives the service what a computer of the account has. The session that belongs to
// it is the bearer token of the request.
type CloudOnRequest struct {
	DataKey  []byte `json:"data_key"`
	DeviceID string `json:"device_id"`
	User     string `json:"user"` // how the person knows the account: a name or an address
}

// CloudOffRequest shows with the data key that it comes from a computer or browser of the account.
type CloudOffRequest struct {
	DataKey []byte `json:"data_key"`
}
