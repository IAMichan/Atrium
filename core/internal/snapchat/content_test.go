package snapchat

import (
	"testing"

	"google.golang.org/protobuf/encoding/protowire"
	"maunium.net/go/mautrix/bridgev2/networkid"
	"maunium.net/go/mautrix/event"
)

func wrap(num protowire.Number, v []byte) []byte {
	return protowire.AppendBytes(protowire.AppendTag(nil, num, protowire.BytesType), v)
}

func TestRender(t *testing.T) {
	chat := append(protowire.AppendVarint(protowire.AppendTag(nil, 1, protowire.VarintType), 7), wrap(2, wrap(1, []byte("Hoi 👻")))...)
	story := wrap(7, wrap(11, wrap(1, []byte("Nice story"))))
	for name, c := range map[string]struct {
		kind int
		in   []byte
		text string
		typ  event.MessageType
		ok   bool
	}{
		"chat":              {kindChat, chat, "Hoi 👻", event.MsgText, true},
		"answer to a story": {kindChat, story, "Nice story", event.MsgText, true},
		"shared answer":     {kindShare, story, "Nice story", event.MsgText, true},
		"snap":              {kindSnap, nil, notices[kindSnap], event.MsgNotice, true},
		"voice":             {kindNote, chat, notices[kindNote], event.MsgNotice, true},
		"broken chat":       {kindChat, []byte{0x12, 0xff}, notices[kindBotResponse], event.MsgNotice, true},
		"status":            {kindStatus, chat, "", event.MsgNotice, false},
		"unknown":           {99, chat, "", event.MsgNotice, false},
	} {
		text, typ, ok := render(c.kind, c.in)
		if text != c.text || typ != c.typ || ok != c.ok {
			t.Errorf("%s: got %q %s %v", name, text, typ, ok)
		}
	}
}

func FuzzField(f *testing.F) {
	f.Add(wrap(2, wrap(1, []byte("x"))))
	f.Fuzz(func(_ *testing.T, b []byte) { messageText(b) })
}

func TestMessageNumber(t *testing.T) {
	if n, ok := messageNumber(messageID("chat", "12")); !ok || n != "12" {
		t.Errorf("got %q %v", n, ok)
	}
	for _, id := range []string{"chat:x12", "chat", "chat:"} {
		if _, ok := messageNumber(networkid.MessageID(id)); ok {
			t.Errorf("%q passed for a message of Snapchat", id)
		}
	}
}
