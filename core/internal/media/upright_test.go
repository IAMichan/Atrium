package media

import (
	"bytes"
	"image"
	"image/color"
	"image/jpeg"
	"testing"
)

// segment is one marker of a JPEG with its content.
func segment(marker byte, content string) []byte {
	n := len(content) + 2
	return append([]byte{0xFF, marker, byte(n >> 8), byte(n)}, content...)
}

func phonePhoto(t *testing.T, img image.Image, orientation byte) []byte {
	t.Helper()
	var buf bytes.Buffer
	if err := jpeg.Encode(&buf, img, &jpeg.Options{Quality: 95}); err != nil {
		t.Fatal(err)
	}
	exif := "Exif\x00\x00MM\x00\x2a\x00\x00\x00\x08\x00\x01\x01\x12\x00\x03\x00\x00\x00\x01\x00" + string(orientation) + "\x00\x00\x00\x00\x00\x00"
	out := append([]byte{0xFF, 0xD8}, segment(0xE1, exif)...)
	out = append(out, segment(0xE2, "ICC_PROFILE\x00\x01\x01profile")...)
	return append(out, buf.Bytes()[2:]...)
}

func TestUpright(t *testing.T) {
	red, green := color.RGBA{220, 30, 30, 255}, color.RGBA{30, 200, 30, 255}
	blue, white := color.RGBA{30, 30, 220, 255}, color.RGBA{240, 240, 240, 255}
	img := image.NewRGBA(image.Rect(0, 0, 95, 64)) // an odd side too
	for y := range 64 {
		for x := range 95 {
			c := [2][2]color.RGBA{{red, green}, {blue, white}}[y/32][x/48]
			img.Set(x, y, c)
		}
	}
	// The corners as they should be seen: top left, top right, bottom left, bottom right.
	for o, want := range map[byte][4]color.RGBA{
		2: {green, red, white, blue},
		3: {white, blue, green, red},
		4: {blue, white, red, green},
		5: {red, blue, green, white},
		6: {blue, red, white, green},
		7: {white, green, blue, red},
		8: {green, white, red, blue},
	} {
		data, w, h := Upright(phonePhoto(t, img, o))
		got, err := jpeg.Decode(bytes.NewReader(data))
		if err != nil {
			t.Fatalf("orientation %d: %v", o, err)
		}
		if side := o >= 5; side != (w == 64 && h == 95) || got.Bounds() != image.Rect(0, 0, w, h) {
			t.Fatalf("orientation %d: %d by %d, picture %v", o, w, h, got.Bounds())
		}
		for i, at := range []image.Point{{8, 8}, {w - 9, 8}, {8, h - 9}, {w - 9, h - 9}} {
			if !near(got.At(at.X, at.Y), want[i]) {
				t.Errorf("orientation %d, corner %d: %v, want %v", o, i, got.At(at.X, at.Y), want[i])
			}
		}
		if exifOrientation(data) != 1 || !bytes.Contains(data, []byte("ICC_PROFILE\x00\x01\x01profile")) {
			t.Errorf("orientation %d: the note is still there, or the colour profile is gone", o)
		}
	}
	for _, o := range []byte{0, 1, 9} {
		if data, _, _ := Upright(phonePhoto(t, img, o)); data != nil {
			t.Errorf("orientation %d was changed", o)
		}
	}
	if data, _, _ := Upright([]byte("no photo")); data != nil {
		t.Error("something else was changed")
	}
}

func near(a color.Color, b color.RGBA) bool {
	r, g, bl, _ := a.RGBA()
	for _, d := range []int{int(r>>8) - int(b.R), int(g>>8) - int(b.G), int(bl>>8) - int(b.B)} {
		if d < -25 || d > 25 {
			return false
		}
	}
	return true
}
