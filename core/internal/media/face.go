package media

import (
	"bytes"
	"encoding/base64"
	"image"
	"image/color"
	"image/jpeg"

	"golang.org/x/image/draw"
)

// Face is the middle of a profile photo as a data address of at most so many bytes: as large and as
// sharp as fits. Empty is for what is no photo, is too large to open safely, or does not fit.
func Face(data []byte, most int) string {
	const head = "data:image/jpeg;base64,"
	src := decodeSafely(data)
	if src == nil {
		return ""
	}
	b := src.Bounds()
	side := min(b.Dx(), b.Dy())
	from := image.Rect(0, 0, side, side).Add(b.Min).Add(image.Pt((b.Dx()-side)/2, (b.Dy()-side)/2))
	for _, size := range []int{128, 96, 72, 48} {
		out := image.NewRGBA(image.Rect(0, 0, size, size))
		draw.Draw(out, out.Bounds(), image.NewUniform(color.White), image.Point{}, draw.Src)
		draw.CatmullRom.Scale(out, out.Bounds(), src, from, draw.Over, nil)
		for _, quality := range []int{75, 60, 45} {
			var buf bytes.Buffer
			if jpeg.Encode(&buf, out, &jpeg.Options{Quality: quality}) != nil {
				return ""
			}
			if len(head)+base64.StdEncoding.EncodedLen(buf.Len()) <= most {
				return head + base64.StdEncoding.EncodeToString(buf.Bytes())
			}
		}
	}
	return ""
}
