package media

import (
	"bytes"
	"image"
	"image/color"
	"image/jpeg"

	"golang.org/x/image/draw"
)

// What a notification shows at most.
const pictureWidth, pictureHeight = 1440, 720

// Picture is a whole photo as a JPEG of at most so many bytes, for in a notification. Nil is for what
// is no photo, or one that is too large to open safely.
func Picture(data []byte, most int) []byte {
	thumbGate.enter()
	defer thumbGate.leave()
	if turned, _, _ := Upright(data); turned != nil {
		data = turned
	}
	src := decodeSafely(data)
	if src == nil {
		return nil
	}
	b := src.Bounds()
	w, h := b.Dx(), b.Dy()
	if w > pictureWidth {
		w, h = pictureWidth, max(1, h*pictureWidth/w)
	}
	if h > pictureHeight {
		w, h = max(1, w*pictureHeight/h), pictureHeight
	}
	out := image.NewRGBA(image.Rect(0, 0, w, h))
	draw.Draw(out, out.Bounds(), image.NewUniform(color.White), image.Point{}, draw.Src)
	draw.ApproxBiLinear.Scale(out, out.Bounds(), src, b, draw.Over, nil)
	for _, quality := range []int{82, 65, 45, 25} {
		var buf bytes.Buffer
		if jpeg.Encode(&buf, out, &jpeg.Options{Quality: quality}) != nil {
			return nil
		}
		if buf.Len() <= most {
			return buf.Bytes()
		}
	}
	return nil
}
