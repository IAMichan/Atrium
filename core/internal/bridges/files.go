package bridges

import (
	"context"

	"maunium.net/go/mautrix/bridgev2"
	"maunium.net/go/mautrix/event"
)

const (
	gifMime = "image/gif"
	mp4Mime = "video/mp4"
)

// loopsGIFs says that a GIF should go as a video that loops: the network shows those as GIFs, and
// takes a GIF picture only after converting it, which needs ffmpeg, or not at all.
func loopsGIFs(f *event.RoomFeatures) bool {
	loop, image := f.File[event.CapMsgGIF], f.File[event.MsgImage]
	return loop != nil && loop.GetMimeSupport(mp4Mime) == event.CapLevelFullySupported &&
		(image == nil || image.GetMimeSupport(gifMime) != event.CapLevelFullySupported)
}

// takes says whether a network takes a file as the kind of message that it is.
func takes(f *event.RoomFeatures, c *event.MessageEventContent) bool {
	file := f.File[c.GetCapMsgType()]
	return file != nil && !file.GetMimeSupport(c.Info.MimeType).Reject()
}

// fitFile gives a photo or video that the network does not take as such another form: a GIF that
// loops becomes an ordinary video, and the rest goes as a document. It returns c itself when nothing
// has to change, and never changes c.
func fitFile(f *event.RoomFeatures, c *event.MessageEventContent) *event.MessageEventContent {
	if f == nil || c.MsgType != event.MsgImage && c.MsgType != event.MsgVideo || c.Info == nil || c.Info.MimeType == "" || takes(f, c) {
		return c
	}
	other, info := *c, *c.Info
	other.Info = &info
	if info.MauGIF {
		if info.MauGIF = false; takes(f, &other) {
			return &other
		}
	}
	if other.MsgType = event.MsgFile; takes(f, &other) {
		return &other
	}
	return c // the bridge says what is wrong
}

// fit does this for what is about to go to the bridge.
func (nb *netBridge) fit(ctx context.Context, ul *bridgev2.UserLogin, evt *event.Event) {
	c, ok := evt.Content.Parsed.(*event.MessageEventContent)
	if !ok || evt.Type != event.EventMessage || ul == nil || ul.Client == nil {
		return
	}
	portal, err := nb.br.GetPortalByMXID(ctx, evt.RoomID)
	if err != nil || portal == nil {
		return
	}
	evt.Content.Parsed = fitFile(ul.Client.GetCapabilities(ctx, portal), c)
}
