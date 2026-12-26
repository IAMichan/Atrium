package push

import (
	"bytes"
	"context"
	"crypto/aes"
	"crypto/cipher"
	"image"
	"image/jpeg"
	"image/png"
	"strings"
	"testing"
	"testing/synctest"
	"time"

	"github.com/IAMichan/atrium/core/internal/model"
	"github.com/IAMichan/atrium/core/internal/store"
)

func TestThePhotoThatSomebodySent(t *testing.T) { synctest.Test(t, testThePhotoThatSomebodySent) }

func testThePhotoThatSomebodySent(t *testing.T) {
	w := start(t)
	var file bytes.Buffer
	if err := png.Encode(&file, image.NewRGBA(image.Rect(0, 0, 900, 1800))); err != nil {
		t.Fatal(err)
	}
	w.Photo = func(id string) ([]byte, error) {
		if id != "beach" {
			return nil, store.ErrNotFound
		}
		return file.Bytes(), nil
	}
	var left [][]byte
	w.Leave = func(_ context.Context, sealed []byte) (string, error) {
		left = append(left, sealed)
		return "place", nil
	}
	send := func(id, kind string) {
		t.Helper()
		if _, err := w.Store.InsertMessage(context.Background(), store.NewMessage{
			ID: id, ChatID: w.bob.ID, SenderID: "bob", SenderName: "Bob", CountUnread: true,
			Attachments: []model.Attachment{{ID: id, Kind: kind}},
		}); err != nil {
			t.Fatal(err)
		}
	}
	w.add(w.phone.device("phone", false))
	send("beach", "image")
	w.expect(note{Title: "Friends · WhatsApp", Body: "New message", Chat: w.bob.ID, Network: "whatsapp"})
	if len(left) > 0 {
		t.Fatal("a photo left for a browser that shows no text")
	}

	// It stays when a text comes after it.
	w.add(w.phone.device("phone", true))
	w.says("Look!")
	for end := time.Now().Add(10 * time.Second); len(w.phone.notes()) == 0; time.Sleep(5 * time.Millisecond) {
		if time.Now().After(end) {
			t.Fatal("nothing came")
		}
	}
	got := w.phone.notes()[0]
	place, key, _ := strings.Cut(got.Photo, ".")
	if place != "place" || len(left) != 1 {
		t.Fatalf("got %+v, %d left", got, len(left))
	}
	block, err := aes.NewCipher(raw(t, key))
	if err != nil {
		t.Fatal(err)
	}
	gcm, _ := cipher.NewGCM(block)
	plain, err := gcm.Open(nil, left[0][:12], left[0][12:], nil)
	if err != nil {
		t.Fatal(err)
	}
	if size, err := jpeg.DecodeConfig(bytes.NewReader(plain)); err != nil || size.Width != 360 || size.Height != 720 {
		t.Errorf("%+v %v", size, err)
	}
}

func TestWhichPhoto(t *testing.T) {
	msg := func(kind, url, state string) *model.Message {
		return &model.Message{Attachments: []model.Attachment{{Kind: kind, URL: url, State: state}}}
	}
	once := msg("image", "/v1/media/once", "")
	once.Kind = model.KindViewOnce
	list := []*model.Message{once, msg("file", "/v1/media/file", ""), msg("image", "", model.MediaOnDemand), {}, msg("sticker", "/v1/media/new", ""), msg("image", "/v1/media/old", "")}
	if got := pictureID(list); got != "new" {
		t.Errorf("got %q", got)
	}
	for address, want := range map[string]bool{
		"https://fcm.googleapis.com/a": true, "https://wns2-am3p.notify.windows.com/a": true,
		"https://web.push.apple.com/a": false, "https://updates.push.services.mozilla.com/a": false,
	} {
		d := newPhone(t).device("phone", true)
		d.Endpoint = address
		if d.showsPictures() != want {
			t.Error(address)
		}
	}
}
