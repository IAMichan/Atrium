package media

import (
	"bytes"
	"context"
	"errors"
	"image"
	"image/png"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"testing"

	"github.com/IAMichan/atrium/core/internal/vault"
)

func onDisk(t *testing.T, dir string, not []byte) (files int) {
	t.Helper()
	err := filepath.WalkDir(dir, func(p string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() {
			return err
		}
		files++
		raw, err := os.ReadFile(p)
		if bytes.Contains(raw, not) {
			t.Errorf("%s can be read", p)
		}
		return err
	})
	if err != nil {
		t.Fatal(err)
	}
	return files
}

// What was stored as it is comes out sealed and works the same.
func TestSealed(t *testing.T) {
	dir := t.TempDir()
	plain, err := New(dir)
	if err != nil {
		t.Fatal(err)
	}
	img := image.NewNRGBA(image.Rect(0, 0, 300, 200))
	for i := range img.Pix {
		img.Pix[i] = byte(i * i)
	}
	var photo bytes.Buffer
	_ = png.Encode(&photo, img)
	id, _, err := plain.Put(bytes.NewReader(photo.Bytes()))
	if err != nil {
		t.Fatal(err)
	}
	if _, _, err = plain.Thumb(id, 64); err != nil {
		t.Fatal(err)
	}
	left, err := plain.TempFile() // of a program that was killed
	if err != nil {
		t.Fatal(err)
	}
	_, _ = left.Write(photo.Bytes())
	_ = left.Close()

	v, _ := vault.New(vault.NewKey())
	var s *Store
	for range 2 {
		if s, err = NewSealed(dir, v); err != nil {
			t.Fatal(err)
		}
		if err = s.SealAll(context.Background()); err != nil {
			t.Fatal(err)
		}
	}
	if n := onDisk(t, dir, []byte("PNG")); n != 1 {
		t.Fatalf("%d files", n)
	}
	if _, err = os.Stat(filepath.Join(dir, id[:2])); !errors.Is(err, fs.ErrNotExist) {
		t.Fatal("the old one is still there", err)
	}
	if b, err := s.Read(id); err != nil || !bytes.Equal(b, photo.Bytes()) {
		t.Fatal("came back otherwise", err)
	}
	f, err := s.Open(id)
	if err != nil || f.Size() != int64(photo.Len()) || f.Plain() != nil {
		t.Fatal(err)
	}
	_, _ = f.Seek(-10, io.SeekEnd)
	if b, err := io.ReadAll(f); err != nil || !bytes.Equal(b, photo.Bytes()[photo.Len()-10:]) {
		t.Fatal(err)
	}
	_ = f.Close()
	for range 2 {
		small, kind, err := s.OpenThumb(id, 64)
		if err != nil || kind != "image/png" {
			t.Fatal(kind, err)
		}
		if c, err := png.DecodeConfig(small); err != nil || c.Width != 64 {
			t.Fatal(c, err)
		}
		_ = small.Close()
	}
	if again, _, err := s.Put(bytes.NewReader(photo.Bytes())); err != nil || again != id {
		t.Fatal(again, err)
	}
	if n := onDisk(t, dir, []byte("PNG")); n != 2 {
		t.Fatalf("%d files", n)
	}
	if err = s.Remove(id); err != nil || !s.Lost(id) {
		t.Fatal(err)
	}
	if n := onDisk(t, dir, []byte("PNG")); n != 0 {
		t.Fatalf("%d files left", n)
	}
}
