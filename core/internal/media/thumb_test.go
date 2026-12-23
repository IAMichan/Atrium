package media

import (
	"bytes"
	"errors"
	"image"
	"image/color"
	"image/jpeg"
	"image/png"
	"os"
	"testing"
)

func put(t *testing.T, s *Store, data []byte) string {
	t.Helper()
	id, _, err := s.Put(bytes.NewReader(data))
	if err != nil {
		t.Fatal(err)
	}
	return id
}

func TestThumbnail(t *testing.T) {
	s, _ := New(t.TempDir())
	img := image.NewRGBA(image.Rect(0, 0, 2000, 1000))
	for x := 0; x < 2000; x += 7 {
		img.Set(x, x/2, color.White)
	}
	var buf bytes.Buffer
	_ = jpeg.Encode(&buf, img, nil)
	id := put(t, s, buf.Bytes())

	p, ct, err := s.Thumb(id, 200) // snaps up to 256
	if err != nil || ct != "image/jpeg" {
		t.Fatalf("thumb: %v %s", err, ct)
	}
	f, _ := os.Open(p)
	defer f.Close()
	got, err := jpeg.Decode(f)
	if err != nil || got.Bounds().Dx() != 256 || got.Bounds().Dy() != 128 {
		t.Fatalf("decoded %v, %v", got.Bounds(), err)
	}
	if p2, _, _ := s.Thumb(id, 256); p2 != p {
		t.Fatal("second request must reuse the cached file")
	}
	// Never upscaled: a request wider than the source falls back to the original.
	small := image.NewRGBA(image.Rect(0, 0, 100, 100))
	buf.Reset()
	_ = jpeg.Encode(&buf, small, nil)
	if _, _, err = s.Thumb(put(t, s, buf.Bytes()), 256); !errors.Is(err, ErrNoThumb) {
		t.Fatalf("small image: %v", err)
	}
	// Widths are bounded.
	if ThumbWidth(100000) != 1024 || ThumbWidth(1) != 64 {
		t.Fatal("widths not snapped")
	}
	// Not an image, and an image bomb (30 megapixels in a few KB) are never decoded.
	if _, _, err = s.Thumb(put(t, s, []byte("hello")), 64); !errors.Is(err, ErrNoThumb) {
		t.Fatalf("text: %v", err)
	}
	bomb := image.NewPaletted(image.Rect(0, 0, 6000, 5000), color.Palette{color.Black, color.White})
	buf.Reset()
	_ = png.Encode(&buf, bomb)
	if _, _, err = s.Thumb(put(t, s, buf.Bytes()), 64); !errors.Is(err, ErrNoThumb) {
		t.Fatalf("bomb: %v", err)
	}
}

func TestExifOrientation(t *testing.T) {
	// SOI, APP1 with a little-endian TIFF block holding orientation 6.
	tiff := []byte{'I', 'I', 42, 0, 8, 0, 0, 0, 1, 0, 0x12, 0x01, 3, 0, 1, 0, 0, 0, 6, 0, 0, 0, 0, 0, 0, 0}
	seg := append([]byte("Exif\x00\x00"), tiff...)
	n := len(seg) + 2
	data := append([]byte{0xFF, 0xD8, 0xFF, 0xE1, byte(n >> 8), byte(n)}, seg...)
	if got := exifOrientation(data); got != 6 {
		t.Fatalf("orientation %d", got)
	}
	if exifOrientation([]byte{0xFF, 0xD8, 0xFF, 0xDA, 0, 2}) != 1 {
		t.Fatal("no exif means 1")
	}
}
