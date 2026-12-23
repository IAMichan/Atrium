package crypt

import (
	"crypto/cipher"
	"crypto/ecdh"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/binary"

	"golang.org/x/crypto/chacha20poly1305"
)

// The channel between a browser and one of the person's own computers. It goes through the
// sync server, which passes the bytes on and can neither read nor change them:
//
//   - both sides prove that they hold the data key of the account (an HMAC over the
//     handshake), so the server cannot take the place of either;
//   - the keys come from a fresh X25519 exchange as well, so a data key that leaks later
//     does not open what was sent before;
//   - every message has the next number as its nonce, so one that is dropped, repeated or
//     swapped does not open and ends the channel.
//
// app/src/renderer/src/web/crypto.ts is the browser's side of the same steps.

// HelloSize is the length of the first message of either side: a public key and an HMAC.
const HelloSize = 32 + sha256.Size

func helloMAC(psk []byte, side, host string, keys ...[]byte) []byte {
	m := hmac.New(sha256.New, psk)
	m.Write([]byte("atrium-relay|" + side + "|" + host + "|"))
	for _, k := range keys {
		m.Write(k)
	}
	return m.Sum(nil)
}

// Channel seals what one side sends and opens what it receives. Seal and Open keep their
// own count, so each may be used by one goroutine at a time.
type Channel struct {
	in, out       cipher.AEAD
	inSeq, outSeq uint64
}

func newChannel(psk, shared []byte, host string, pubClient, pubHost []byte, isHost bool) *Channel {
	id := sha256.Sum256([]byte(host))
	secret := append(append([]byte{}, shared...), psk...)
	for _, part := range [][]byte{id[:], pubClient, pubHost} {
		secret = append(secret, part...)
	}
	root := derive(secret, "relay-root")
	aead := func(info string) cipher.AEAD {
		a, err := chacha20poly1305.NewX(derive(root, info))
		if err != nil {
			panic(err)
		}
		return a
	}
	toHost, toClient := aead("relay-to-host"), aead("relay-to-client")
	if isHost {
		return &Channel{in: toHost, out: toClient}
	}
	return &Channel{in: toClient, out: toHost}
}

func seqNonce(n uint64) []byte {
	b := make([]byte, chacha20poly1305.NonceSizeX)
	binary.BigEndian.PutUint64(b[len(b)-8:], n)
	return b
}

// Seal encrypts the next message.
func (c *Channel) Seal(plain []byte) []byte {
	out := c.out.Seal(nil, seqNonce(c.outSeq), plain, nil)
	c.outSeq++
	return out
}

// Open decrypts the next message. After an error the channel is of no use any more.
func (c *Channel) Open(sealed []byte) ([]byte, error) {
	plain, err := c.in.Open(nil, seqNonce(c.inSeq), sealed, nil)
	if err != nil {
		return nil, ErrDecrypt
	}
	c.inSeq++
	return plain, nil
}

// AnswerChannel is the computer's side: it checks the first message of the browser and gives
// the answer to send back. host is the id of this computer, so a message meant for another
// one is refused.
func AnswerChannel(dataKey []byte, host string, hello []byte) (*Channel, []byte, error) {
	psk := derive(dataKey, "relay")
	if len(hello) != HelloSize {
		return nil, nil, ErrDecrypt
	}
	pubClient, mac := hello[:32], hello[32:]
	if !hmac.Equal(mac, helloMAC(psk, "client", host, pubClient)) {
		return nil, nil, ErrDecrypt
	}
	priv, shared, err := exchange(pubClient)
	if err != nil {
		return nil, nil, ErrDecrypt
	}
	pubHost := priv.PublicKey().Bytes()
	answer := append(append([]byte{}, pubHost...), helloMAC(psk, "host", host, pubClient, pubHost)...)
	return newChannel(psk, shared, host, pubClient, pubHost, true), answer, nil
}

func exchange(peer []byte) (*ecdh.PrivateKey, []byte, error) {
	priv, err := ecdh.X25519().GenerateKey(rand.Reader)
	if err != nil {
		return nil, nil, err
	}
	pub, err := ecdh.X25519().NewPublicKey(peer)
	if err != nil {
		return nil, nil, err
	}
	shared, err := priv.ECDH(pub)
	return priv, shared, err
}

// ChannelOffer is the browser's side before the answer came. The app has it in TypeScript;
// this one is for tests and for clients in Go.
type ChannelOffer struct {
	psk  []byte
	host string
	priv *ecdh.PrivateKey
}

// OfferChannel makes the first message for the computer with the id host.
func OfferChannel(dataKey []byte, host string) (*ChannelOffer, []byte) {
	priv, err := ecdh.X25519().GenerateKey(rand.Reader)
	if err != nil {
		panic(err)
	}
	o := &ChannelOffer{psk: derive(dataKey, "relay"), host: host, priv: priv}
	pub := priv.PublicKey().Bytes()
	return o, append(append([]byte{}, pub...), helloMAC(o.psk, "client", host, pub)...)
}

// Accept checks the answer of the computer and opens the channel.
func (o *ChannelOffer) Accept(answer []byte) (*Channel, error) {
	if len(answer) != HelloSize {
		return nil, ErrDecrypt
	}
	pubClient, pubHost := o.priv.PublicKey().Bytes(), answer[:32]
	if !hmac.Equal(answer[32:], helloMAC(o.psk, "host", o.host, pubClient, pubHost)) {
		return nil, ErrDecrypt
	}
	pub, err := ecdh.X25519().NewPublicKey(pubHost)
	if err != nil {
		return nil, ErrDecrypt
	}
	shared, err := o.priv.ECDH(pub)
	if err != nil {
		return nil, ErrDecrypt
	}
	return newChannel(o.psk, shared, o.host, pubClient, pubHost, false), nil
}
