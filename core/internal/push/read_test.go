package push

import (
	"context"
	"testing"
	"testing/synctest"
)

func TestReadingTakesTheNotificationAway(t *testing.T) {
	synctest.Test(t, testReadingTakesTheNotificationAway)
}

func testReadingTakesTheNotificationAway(t *testing.T) {
	w, ctx := start(t), context.Background()
	w.Store.OnRead = w.Read
	d := w.phone.device("phone", true)
	d.Reads = true
	w.add(d)
	read := func() {
		t.Helper()
		if _, err := w.Store.MarkChatRead(ctx, w.bob.ID); err != nil {
			t.Fatal(err)
		}
	}
	hello := note{Title: "Friends · WhatsApp", Body: "Bob: Hello", Chat: w.bob.ID, Network: "whatsapp"}
	w.says("Hello")
	w.expect(hello)
	read()
	read()
	w.expect(note{Chat: w.bob.ID, Read: true})
	read()
	w.expect()

	// What comes right after it stays, and goes when that is read.
	w.says("Hello")
	w.expect(hello)
	read()
	w.says("Hello")
	w.expect(hello)
	read()
	w.expect(note{Chat: w.bob.ID, Read: true})

	// A page from before this would show it as a message.
	d.Reads = false
	w.add(d)
	w.says("Hello")
	w.expect(hello)
	read()
	w.expect()

	d.Reads = true
	if !d.takesReads() {
		t.Error("Chrome takes it")
	}
	for _, address := range []string{"https://web.push.apple.com/a", "https://updates.push.services.mozilla.com/a"} {
		if d.Endpoint = address; d.takesReads() {
			t.Error(address)
		}
	}
}
