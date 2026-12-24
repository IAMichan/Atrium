// Package upload turns a file the user attaches into a stored attachment.
package upload

import (
	"bytes"
	"context"
	"mime"
	"os"
	"path/filepath"
	"strings"

	"github.com/IAMichan/atrium/core/internal/media"
	"github.com/IAMichan/atrium/core/internal/model"
	"github.com/IAMichan/atrium/core/internal/store"
	"github.com/IAMichan/atrium/core/internal/voice"
)

// Save puts a file in the media store. Voice recordings from the app are
// changed to Ogg on the way, which is what the networks play as voice.
func Save(ctx context.Context, st *store.Store, md *media.Store, up model.Upload) (*model.Attachment, error) {
	att := &model.Attachment{
		ID: up.MediaID, Name: up.Name, Mime: up.Mime, Size: up.Size, Width: up.Width, Height: up.Height,
		DurationMS: up.DurationMS, Voice: up.Voice, Waveform: up.Waveform,
	}
	if up.MediaID != "" { // already stored: a forward, or a sticker used again
		meta, err := st.GetMediaMeta(ctx, up.MediaID)
		if err != nil {
			return nil, err
		}
		att.Mime, att.Size, att.Name = meta.Mime, meta.Size, first(up.Name, meta.Name)
		att.Kind = kind(up, att.Mime)
		att.GIF = up.GIF && att.Kind == "video"
		if !isPhoto(att) {
			return att, nil
		}
		data, err := md.Read(att.ID)
		if err != nil {
			return att, nil // sending it tells what is wrong
		}
		if turned, err := putUpright(md, att, data); err != nil || !turned {
			return att, err
		}
		return att, putMeta(ctx, st, att)
	}
	if att.Mime == "" || att.Mime == "application/octet-stream" {
		if t := mime.TypeByExtension(strings.ToLower(filepath.Ext(up.Name))); t != "" {
			att.Mime = t
		}
	}
	att.Kind = kind(up, att.Mime)
	att.GIF = up.GIF && att.Kind == "video"
	if isPhoto(att) {
		data, err := os.ReadFile(up.Path) // #nosec G304 -- our own temp file
		if err != nil {
			return nil, err
		}
		if turned, err := putUpright(md, att, data); err != nil {
			return nil, err
		} else if turned {
			return att, putMeta(ctx, st, att)
		}
	}
	var err error
	if att.ID, att.Size, err = md.PutFile(up.Path); err != nil {
		return nil, err
	}
	if up.Voice && strings.HasPrefix(att.Mime, "audio/webm") {
		raw, err := md.Read(att.ID)
		if err != nil {
			return nil, err
		}
		var ogg bytes.Buffer
		length, err := voice.WebMToOgg(raw, &ogg)
		if err != nil {
			return nil, err
		}
		if att.ID, att.Size, err = md.Put(&ogg); err != nil {
			return nil, err
		}
		att.Mime, att.Name, att.DurationMS = "audio/ogg; codecs=opus", "Voice message.ogg", int(length.Milliseconds())
	}
	att.Kind = kind(up, att.Mime)
	att.GIF = up.GIF && att.Kind == "video"
	return att, putMeta(ctx, st, att)
}

func putMeta(ctx context.Context, st *store.Store, att *model.Attachment) error {
	return st.PutMediaMeta(ctx, store.MediaMeta{ID: att.ID, Mime: att.Mime, Name: att.Name, Size: att.Size})
}

// maxPhoto is the largest file that is looked at as a photo.
const maxPhoto = 64 << 20

func isPhoto(att *model.Attachment) bool {
	return att.Kind == "image" && (att.Mime == "image/jpeg" || att.Mime == "image/jpg") && att.Size <= maxPhoto
}

// putUpright stores a photo that a phone saved on its side the right way up, and says whether it
// was one. See media.Upright.
func putUpright(md *media.Store, att *model.Attachment, data []byte) (bool, error) {
	turned, width, height := media.Upright(data)
	if turned == nil {
		return false, nil
	}
	id, size, err := md.Put(bytes.NewReader(turned))
	if err != nil {
		return false, err
	}
	att.ID, att.Size, att.Width, att.Height = id, size, width, height
	return true, nil
}

func kind(up model.Upload, mimeType string) string {
	if up.Sticker {
		return "sticker"
	}
	return model.AttachmentKind(mimeType)
}

func first(a, b string) string {
	if a != "" {
		return a
	}
	return b
}
