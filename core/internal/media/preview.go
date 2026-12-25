package media

import (
	"bytes"
	"encoding/base64"
	"image"
	"image/color"
	"image/jpeg"

	"golang.org/x/image/draw"
	_ "golang.org/x/image/webp" // people send these too
)

const (
	previewSize   = 320
	previewSource = 32 << 20
)

// decodeSafely opens a photo, or gives nil when it is none or takes too much memory.
func decodeSafely(data []byte) image.Image {
	if len(data) > previewSource {
		return nil
	}
	size, _, err := image.DecodeConfig(bytes.NewReader(data))
	if err != nil || size.Width < 1 || size.Height < 1 || size.Width > maxSourcePixels/size.Height {
		return nil
	}
	src, _, err := image.Decode(bytes.NewReader(data))
	if err != nil {
		return nil
	}
	return src
}

// Preview is a small version of a photo as a data address, for a question about it. Empty is for what
// is no photo, or one that is too large to open safely.
func Preview(data []byte) string {
	src := decodeSafely(data)
	if src == nil {
		return ""
	}
	b := src.Bounds()
	w, h := b.Dx(), b.Dy()
	if long := max(w, h); long > previewSize {
		w, h = max(1, w*previewSize/long), max(1, h*previewSize/long)
	}
	out := image.NewRGBA(image.Rect(0, 0, w, h))
	draw.Draw(out, out.Bounds(), image.NewUniform(color.White), image.Point{}, draw.Src)
	draw.ApproxBiLinear.Scale(out, out.Bounds(), src, b, draw.Over, nil)
	var buf bytes.Buffer
	if jpeg.Encode(&buf, out, &jpeg.Options{Quality: 80}) != nil {
		return ""
	}
	return "data:image/jpeg;base64," + base64.StdEncoding.EncodeToString(buf.Bytes())
}
