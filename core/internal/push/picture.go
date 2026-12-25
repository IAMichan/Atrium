package push

import (
	"context"
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"strings"
	"time"

	"github.com/IAMichan/atrium/core/internal/media"
	"github.com/IAMichan/atrium/core/internal/model"
)

const (
	maxPicture = 250 << 10
	// leaveFor is how long a notification waits for its photo to be left on the server.
	leaveFor = 10 * time.Second
)

// showsPictures says whether the browser of this address can have a photo in a notification. Safari and
// Firefox cannot.
func (d Device) showsPictures() bool {
	u, err := d.check()
	return err == nil && !strings.HasSuffix(u.Hostname(), ".apple.com") && !strings.HasSuffix(u.Hostname(), ".mozilla.com")
}

// pictureID is the newest photo or sticker of these messages that is stored here, or empty.
func pictureID(list []*model.Message) string {
	for _, m := range list {
		if m.Kind == model.KindViewOnce {
			continue
		}
		for _, a := range m.Attachments {
			if id, ok := strings.CutPrefix(a.URL, "/v1/media/"); ok && id != "" && a.State == "" && (a.Kind == "image" || a.Kind == "sticker") {
				return id
			}
		}
	}
	return ""
}

// leave seals the photo of these messages, puts it where the browser can get it and says where, with
// the key: "name.key". Empty is no photo.
func (s *Service) leave(ctx context.Context, list []*model.Message) string {
	id := pictureID(list)
	if id == "" || s.Photo == nil || s.Leave == nil {
		return ""
	}
	data, err := s.Photo(id)
	if err != nil {
		return ""
	}
	if data = media.Picture(data, maxPicture); data == nil {
		return ""
	}
	sealed, key, err := sealPicture(data)
	if err != nil {
		return ""
	}
	ctx, cancel := context.WithTimeout(ctx, leaveFor)
	defer cancel()
	name, err := s.Leave(ctx, sealed)
	if err != nil || name == "" || len(name) > 100 {
		s.Log.Debug().Err(err).Msg("A notification goes without its photo")
		return ""
	}
	return name + "." + b64.EncodeToString(key)
}

// sealPicture encrypts with a new key (AES-256-GCM, the nonce first).
func sealPicture(data []byte) (sealed, key []byte, err error) {
	key, nonce := make([]byte, 32), make([]byte, 12)
	_, _ = rand.Read(key) // never fails
	_, _ = rand.Read(nonce)
	block, err := aes.NewCipher(key)
	if err != nil {
		return nil, nil, err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return nil, nil, err
	}
	return gcm.Seal(nonce, nonce, data, nil), key, nil
}
