package media

import (
	"bytes"
	"encoding/binary"
	"image"
	"image/jpeg"
	"sync"
)

const (
	// maxUprightPixels leaves room for the 48 megapixels of a phone.
	maxUprightPixels = 50 << 20
	// uprightQuality is higher than that of a thumbnail: this is the photo itself.
	uprightQuality = 92
)

// uprightMu turns one photo at a time: a large one takes some 150 MB while it is turned.
var uprightMu sync.Mutex

// Upright turns a JPEG the way its EXIF orientation says, and leaves that orientation out. A phone
// saves a photo as its sensor saw it, with a note how to turn it. Not every network and app reads
// that note: WhatsApp got a preview on its side. The colour profile stays, the other EXIF data,
// such as the place, does not. Nil means that the photo can go as it is.
func Upright(data []byte) (turned []byte, width, height int) {
	o := exifOrientation(data)
	if o < 2 || o > 8 {
		return nil, 0, 0
	}
	cfg, err := jpeg.DecodeConfig(bytes.NewReader(data))
	if err != nil || cfg.Width <= 0 || cfg.Height <= 0 || cfg.Width*cfg.Height > maxUprightPixels {
		return nil, 0, 0
	}
	uprightMu.Lock()
	defer uprightMu.Unlock()
	img, err := jpeg.Decode(bytes.NewReader(data))
	if err != nil {
		return nil, 0, 0
	}
	if img = turn(img, o); img == nil {
		return nil, 0, 0
	}
	var buf bytes.Buffer
	if err = jpeg.Encode(&buf, img, &jpeg.Options{Quality: uprightQuality}); err != nil {
		return nil, 0, 0
	}
	// The profile goes right after the two bytes that start a JPEG.
	out := buf.Bytes()
	turned = append(append(append([]byte{}, out[:2]...), colorProfile(data)...), out[2:]...)
	return turned, img.Bounds().Dx(), img.Bounds().Dy()
}

// turn works on the planes of a JPEG as they are, without a detour through RGB. Nil for the rare
// kinds that it does not know.
func turn(img image.Image, o int) image.Image {
	b := img.Bounds()
	w, h := b.Dx(), b.Dy()
	to := image.Rect(0, 0, w, h)
	if o >= 5 {
		to = image.Rect(0, 0, h, w)
	}
	switch src := img.(type) {
	case *image.Gray:
		dst := image.NewGray(to)
		turnPlane(dst.Pix, dst.Stride, src.Pix, src.Stride, w, h, o)
		return dst
	case *image.YCbCr:
		ratio, cw, ch := src.SubsampleRatio, w, h
		switch ratio {
		case image.YCbCrSubsampleRatio444:
		case image.YCbCrSubsampleRatio420:
			cw, ch = (w+1)/2, (h+1)/2
		case image.YCbCrSubsampleRatio422:
			cw = (w + 1) / 2
			if o >= 5 {
				ratio = image.YCbCrSubsampleRatio440
			}
		case image.YCbCrSubsampleRatio440:
			ch = (h + 1) / 2
			if o >= 5 {
				ratio = image.YCbCrSubsampleRatio422
			}
		default:
			return nil
		}
		dst := image.NewYCbCr(to, ratio)
		turnPlane(dst.Y, dst.YStride, src.Y, src.YStride, w, h, o)
		turnPlane(dst.Cb, dst.CStride, src.Cb, src.CStride, cw, ch, o)
		turnPlane(dst.Cr, dst.CStride, src.Cr, src.CStride, cw, ch, o)
		return dst
	}
	return nil
}

// turnPlane copies a plane of w by h for an EXIF orientation. Every step to the right or down in
// the result is a fixed step in the source.
func turnPlane(dst []byte, dstStride int, src []byte, srcStride, w, h, o int) {
	right, bottom := w-1, (h-1)*srcStride
	var start, stepX, stepY int
	switch o {
	case 2: // mirrored
		start, stepX, stepY = right, -1, srcStride
	case 3: // upside down
		start, stepX, stepY = right+bottom, -1, -srcStride
	case 4: // upside down and mirrored
		start, stepX, stepY = bottom, 1, -srcStride
	case 5: // on its side and mirrored
		start, stepX, stepY = 0, srcStride, 1
	case 6: // to be turned a quarter clockwise
		start, stepX, stepY = bottom, -srcStride, 1
	case 7: // on its other side and mirrored
		start, stepX, stepY = right+bottom, -srcStride, -1
	case 8: // to be turned a quarter counterclockwise
		start, stepX, stepY = right, srcStride, -1
	}
	if o >= 5 {
		w, h = h, w
	}
	for y := range h {
		from := start + y*stepY
		row := dst[y*dstStride : y*dstStride+w]
		for x := range row {
			row[x] = src[from]
			from += stepX
		}
	}
}

// colorProfile returns the segments of a JPEG with its ICC profile. Without it the colours of an
// iPhone photo, which are Display P3, turn dull.
func colorProfile(data []byte) (out []byte) {
	for i := 2; i+4 <= len(data) && data[i] == 0xFF; {
		size := int(binary.BigEndian.Uint16(data[i+2:]))
		end := i + 2 + size
		if data[i+1] == 0xDA || size < 2 || end > len(data) {
			break
		}
		if data[i+1] == 0xE2 && bytes.HasPrefix(data[i+4:end], []byte("ICC_PROFILE\x00")) {
			out = append(out, data[i:end]...)
		}
		i = end
	}
	return out
}
