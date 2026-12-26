package proto

// PasskeyAction is what the secret of a passkey signs to get in.
const PasskeyAction = "passkey-login"

// Passkey is one that opens the account in a browser.
type Passkey struct {
	ID      string `json:"id"`
	Label   string `json:"label"`
	Created int64  `json:"created"`
	Used    int64  `json:"used"` // 0 when it never was
}

type PasskeyChallenge struct {
	Challenge []byte `json:"challenge"`
}

type PasskeyLoginRequest struct {
	ID        string `json:"id"`
	Challenge []byte `json:"challenge"`
	Sig       []byte `json:"sig"`
}

type PasskeyLoginResponse struct {
	Session
	KeyCheck []byte `json:"key_check"`
	// Sealed has the data key, for the secret of the passkey only.
	Sealed []byte `json:"sealed"`
}

type AddPasskeyRequest struct {
	ID        string `json:"id"` // of the credential, as WebAuthn writes it
	Label     string `json:"label"`
	PublicKey []byte `json:"public_key"`
	Sealed    []byte `json:"sealed"`
	Proof     *Proof `json:"proof,omitempty"`
}

// Bind is what a proof for adding this passkey covers.
func (r AddPasskeyRequest) Bind() []byte { return bind([]byte(r.ID), r.PublicKey, r.Sealed) }
