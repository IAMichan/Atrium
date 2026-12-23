package proto

// Reading along in a browser: the sync server connects a browser to a computer of the same
// account and passes sealed messages on. See docs/web.md.

// RelayLabelHeader carries the sealed name of a computer that takes browsers.
const RelayLabelHeader = "X-Atrium-Label"

// RelayLabelID is the record id the name is sealed under.
const RelayLabelID = "relay-label"

// RelayMaxMessage is the largest message that is passed on, sealed.
const RelayMaxMessage = 80 << 10

// RelayHost is a computer that a browser can connect to now.
type RelayHost struct {
	ID    string `json:"id"`    // the device id
	Label []byte `json:"label"` // its name, sealed with the data key
	Since int64  `json:"since"`
}

// RelayTicketRequest asks for a ticket: a WebSocket of a browser cannot carry a token.
type RelayTicketRequest struct {
	Host string `json:"host"`
}

type RelayTicketResponse struct {
	Ticket string `json:"ticket"`
}

// RelayNotice tells a computer that a browser waits for it.
type RelayNotice struct {
	Open string `json:"open"` // the id to answer on
}
