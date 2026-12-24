package media

import (
	"bytes"
	"encoding/base64"
	"image"
	"image/png"
	"strings"
	"testing"
)

func TestPreview(t *testing.T) {
	var buf bytes.Buffer
	if err := png.Encode(&buf, image.NewRGBA(image.Rect(0, 0, 1000, 10))); err != nil {
		t.Fatal(err)
	}
	raw, ok := strings.CutPrefix(Preview(buf.Bytes()), "data:image/jpeg;base64,")
	data, err := base64.StdEncoding.DecodeString(raw)
	size, _, err2 := image.DecodeConfig(bytes.NewReader(data))
	if !ok || err != nil || err2 != nil || size.Width != previewSize || size.Height != 3 {
		t.Errorf("%v %v %v %+v", ok, err, err2, size)
	}
	// A header that claims to be enormous is not opened.
	bomb := bytes.Clone(buf.Bytes())
	copy(bomb[16:24], []byte{0, 1, 0, 0, 0, 1, 0, 0})
	for _, data := range [][]byte{bomb, []byte("no photo"), nil} {
		if got := Preview(data); got != "" {
			t.Errorf("%.40s", got)
		}
	}
}
