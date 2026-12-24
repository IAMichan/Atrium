package upload

import (
	"bytes"
	"image"
	"image/jpeg"
	"os"
	"path/filepath"
	"testing"

	"github.com/IAMichan/atrium/core/internal/events"
	"github.com/IAMichan/atrium/core/internal/media"
	"github.com/IAMichan/atrium/core/internal/model"
	"github.com/IAMichan/atrium/core/internal/store"
)

// A photo of a phone goes out upright, as a new file and as one that is stored already.
func TestSaveTurnsAPhoto(t *testing.T) {
	ctx, dir := t.Context(), t.TempDir()
	st, err := store.Open(ctx, filepath.Join(dir, "test.db"), events.NewHub())
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = st.Close() })
	md, err := media.New(filepath.Join(dir, "media"))
	if err != nil {
		t.Fatal(err)
	}
	var buf bytes.Buffer
	if err = jpeg.Encode(&buf, image.NewGray(image.Rect(0, 0, 80, 48)), nil); err != nil {
		t.Fatal(err)
	}
	plain := buf.Bytes()
	exif := "\xFF\xE1\x00\x22Exif\x00\x00MM\x00\x2a\x00\x00\x00\x08\x00\x01\x01\x12\x00\x03\x00\x00\x00\x01\x00\x06\x00\x00\x00\x00\x00\x00"
	onItsSide := append([]byte("\xFF\xD8"+exif), plain[2:]...)

	path := filepath.Join(dir, "image.jpg")
	if err = os.WriteFile(path, onItsSide, 0o600); err != nil {
		t.Fatal(err)
	}
	stored, _, err := md.Put(bytes.NewReader(onItsSide))
	if err != nil {
		t.Fatal(err)
	}
	if err = st.PutMediaMeta(ctx, store.MediaMeta{ID: stored, Mime: "image/jpeg", Name: "image.jpg", Size: int64(len(onItsSide))}); err != nil {
		t.Fatal(err)
	}
	for name, up := range map[string]model.Upload{
		"new":    {Path: path, Name: "image.jpg", Mime: "image/jpeg", Size: int64(len(onItsSide)), Width: 80, Height: 48},
		"stored": {MediaID: stored},
	} {
		att, err := Save(ctx, st, md, up)
		if err != nil {
			t.Fatalf("%s: %v", name, err)
		}
		data, err := md.Read(att.ID)
		if err != nil {
			t.Fatalf("%s: %v", name, err)
		}
		cfg, err := jpeg.DecodeConfig(bytes.NewReader(data))
		if err != nil || cfg.Width != 48 || cfg.Height != 80 || att.Width != 48 || att.Height != 80 || att.Size != int64(len(data)) {
			t.Errorf("%s: %+v, picture %d by %d, %v", name, att, cfg.Width, cfg.Height, err)
		}
		if meta, err := st.GetMediaMeta(ctx, att.ID); err != nil || meta.Mime != "image/jpeg" || meta.Name != "image.jpg" {
			t.Errorf("%s: %+v %v", name, meta, err)
		}
	}

	if err = os.WriteFile(path, plain, 0o600); err != nil {
		t.Fatal(err)
	}
	att, err := Save(ctx, st, md, model.Upload{Path: path, Name: "image.jpg", Mime: "image/jpeg", Size: int64(len(plain))})
	if err != nil {
		t.Fatal(err)
	}
	if data, _ := md.Read(att.ID); !bytes.Equal(data, plain) {
		t.Error("a photo that was upright already is changed")
	}
}
