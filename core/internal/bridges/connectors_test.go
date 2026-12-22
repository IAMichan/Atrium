package bridges

import (
	"testing"
	"time"

	whatsapp "go.mau.fi/mautrix-whatsapp/pkg/connector"
)

// The overrides sit on top of the example config of the connector: what they do not name stays.
func TestWhatsAppHistoryConfig(t *testing.T) {
	for _, c := range registry {
		if c.Network != "whatsapp" {
			continue
		}
		nc, err := c.New()
		if err != nil {
			t.Fatal(err)
		}
		hs := nc.(*whatsapp.WhatsAppConnector).Config.HistorySync
		if hs.DispatchWait != 5*time.Second || hs.MaxInitialConversations != -1 {
			t.Fatalf("history sync: wait %v, conversations %d", hs.DispatchWait, hs.MaxInitialConversations)
		}
		return
	}
	t.Fatal("no WhatsApp connector")
}
