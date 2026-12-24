package bridges

import (
	"context"
	"os"
	"path/filepath"
	"testing"

	"maunium.net/go/mautrix/event"

	"github.com/IAMichan/atrium/core/internal/model"
)

func takesOnly(kinds map[event.CapabilityMsgType][]string) *event.RoomFeatures {
	f := &event.RoomFeatures{File: event.FileFeatureMap{}}
	for kind, mimes := range kinds {
		f.File[kind] = &event.FileFeatures{MimeTypes: map[string]event.CapabilitySupportLevel{}}
		for _, m := range mimes {
			f.File[kind].MimeTypes[m] = event.CapLevelFullySupported
		}
	}
	return f
}

// What WhatsApp takes on a computer without ffmpeg.
func likeWhatsApp() *event.RoomFeatures {
	f := takesOnly(map[event.CapabilityMsgType][]string{
		event.MsgImage: {"image/jpeg"}, event.MsgVideo: {mp4Mime}, event.CapMsgGIF: {mp4Mime}, event.MsgFile: {"*/*"},
	})
	f.File[event.MsgImage].MimeTypes[gifMime] = event.CapLevelRejected
	return f
}

func TestLoopsGIFs(t *testing.T) {
	if !loopsGIFs(likeWhatsApp()) {
		t.Error("WhatsApp shows a video that loops as a GIF")
	}
	withFFmpeg := likeWhatsApp()
	withFFmpeg.File[event.MsgImage].MimeTypes[gifMime] = event.CapLevelPartialSupport
	if !loopsGIFs(withFFmpeg) {
		t.Error("a GIF should not have to be converted")
	}
	for name, f := range map[string]*event.RoomFeatures{
		"takes both":     takesOnly(map[event.CapabilityMsgType][]string{event.MsgImage: {gifMime}, event.CapMsgGIF: {gifMime, mp4Mime}}),
		"takes pictures": takesOnly(map[event.CapabilityMsgType][]string{event.MsgImage: {gifMime}, event.CapMsgGIF: {gifMime}}),
		"takes no files": {},
	} {
		if loopsGIFs(f) {
			t.Errorf("a network that %s gets the picture", name)
		}
	}
}

func TestFitFile(t *testing.T) {
	noGIFs := takesOnly(map[event.CapabilityMsgType][]string{event.MsgVideo: {mp4Mime}})
	for _, c := range []struct {
		name     string
		features *event.RoomFeatures
		kind     event.MessageType
		mime     string
		loops    bool
		want     event.MessageType
		stays    bool // a GIF
	}{
		{"photo", likeWhatsApp(), event.MsgImage, "image/jpeg", false, event.MsgImage, false},
		{"GIF as a video", likeWhatsApp(), event.MsgVideo, mp4Mime, true, event.MsgVideo, true},
		{"GIF as a picture", likeWhatsApp(), event.MsgImage, gifMime, false, event.MsgFile, false},
		{"GIF where videos do not loop", noGIFs, event.MsgVideo, mp4Mime, true, event.MsgVideo, false},
		{"nothing fits", noGIFs, event.MsgImage, gifMime, false, event.MsgImage, false},
		{"nothing known", nil, event.MsgImage, gifMime, false, event.MsgImage, false},
	} {
		in := &event.MessageEventContent{MsgType: c.kind, Info: &event.FileInfo{MimeType: c.mime, MauGIF: c.loops}}
		if out := fitFile(c.features, in); out.MsgType != c.want || out.Info.MauGIF != c.stays {
			t.Errorf("%s: got %s, loops %v", c.name, out.MsgType, out.Info.MauGIF)
		}
		if in.MsgType != c.kind || in.Info.MauGIF != c.loops {
			t.Errorf("%s: the original changed", c.name)
		}
	}
}

func TestSendGIF(t *testing.T) {
	m, st, client, _ := startFake(t)
	client.mu.Lock()
	client.files = likeWhatsApp().File
	client.mu.Unlock()
	ctx := context.Background()
	chat := openChat(t, st, client, "bob")
	send := func(name, mime string) *model.Message {
		path := filepath.Join(t.TempDir(), name)
		if err := os.WriteFile(path, []byte("moving"), 0o600); err != nil {
			t.Fatal(err)
		}
		msg, err := m.SendMedia(ctx, chat, model.Upload{Path: path, Name: name, Mime: mime, GIF: true}, model.Outgoing{})
		if err != nil {
			t.Fatal(err)
		}
		return msg
	}
	if msg := send("cat.mp4", mp4Mime); !msg.Attachments[0].GIF {
		t.Error("the video does not loop here")
	}
	eventually(t, "the GIF", func() (bool, bool) { return true, client.done("m.video cat.mp4") && client.done("gif") })
	if msg := send("dog.gif", gifMime); msg.Attachments[0].GIF {
		t.Error("only a video is marked")
	}
	eventually(t, "the picture as a document", func() (bool, bool) { return true, client.done("m.file dog.gif") })
}
