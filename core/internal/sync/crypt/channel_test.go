package crypt

import (
	"bytes"
	"testing"
)

func pair(t *testing.T, key []byte) (client, host *Channel) {
	t.Helper()
	offer, hello := OfferChannel(key, "pc")
	host, answer, err := AnswerChannel(key, "pc", hello)
	if err != nil {
		t.Fatal(err)
	}
	if client, err = offer.Accept(answer); err != nil {
		t.Fatal(err)
	}
	return client, host
}

func TestChannelCarriesMessagesBothWays(t *testing.T) {
	client, host := pair(t, NewDataKey())
	for _, m := range []string{"one", "two", ""} {
		if got, err := host.Open(client.Seal([]byte(m))); err != nil || string(got) != m {
			t.Fatalf("to the host: %q %v", got, err)
		}
		if got, err := client.Open(host.Seal([]byte(m))); err != nil || string(got) != m {
			t.Fatalf("to the client: %q %v", got, err)
		}
	}
}

func TestChannelRefusesWhatTheServerCouldDo(t *testing.T) {
	key := NewDataKey()
	offer, hello := OfferChannel(key, "pc")

	if _, _, err := AnswerChannel(NewDataKey(), "pc", hello); err == nil {
		t.Error("a browser with another key got in")
	}
	if _, _, err := AnswerChannel(key, "laptop", hello); err == nil {
		t.Error("a hello for one computer worked on another")
	}
	swapped := append([]byte{}, hello...)
	swapped[0] ^= 1
	if _, _, err := AnswerChannel(key, "pc", swapped); err == nil {
		t.Error("a changed public key was accepted")
	}
	_, answer, _ := AnswerChannel(key, "pc", hello)
	forged := append([]byte{}, answer...)
	forged[3] ^= 1
	if _, err := offer.Accept(forged); err == nil {
		t.Error("a changed answer was accepted")
	}
	// The hello itself sent back is not an answer.
	if _, err := offer.Accept(hello); err == nil {
		t.Error("a reflected hello was accepted")
	}

	client, host := pair(t, key)
	first, second := client.Seal([]byte("first")), client.Seal([]byte("second"))
	if _, err := host.Open(second); err == nil {
		t.Error("a message was skipped unnoticed")
	}
	if _, err := host.Open(first); err != nil {
		t.Fatal(err)
	}
	if _, err := host.Open(first); err == nil {
		t.Error("a message worked twice")
	}
	if _, err := client.Open(second); err == nil {
		t.Error("a message was reflected")
	}
	if bytes.Contains(first, []byte("first")) {
		t.Error("readable on the way")
	}
}
