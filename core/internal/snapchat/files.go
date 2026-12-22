package snapchat

import (
	"bytes"
	"context"
	"fmt"
	"io"
	"net/http"
	"strconv"
	"strings"

	"maunium.net/go/mautrix"
	"maunium.net/go/mautrix/bridgev2"
	"maunium.net/go/mautrix/bridgev2/networkid"
	"maunium.net/go/mautrix/event"
	"maunium.net/go/mautrix/mediaproxy"
)

var _ bridgev2.DirectMediableNetwork = (*Connector)(nil)

// SetUseDirectMedia is there for the interface: files always come in after their message.
func (s *Connector) SetUseDirectMedia() {}

// fileParts makes a part for every file of a message, with an address to fetch it from later.
func (c *client) fileParts(ctx context.Context, chat string, m *pageMessage) []*bridgev2.ConvertedMessagePart {
	var parts []*bridgev2.ConvertedMessagePart
	for i, f := range m.Files {
		content := &event.MessageEventContent{Info: &event.FileInfo{Width: f.Width, Height: f.Height}}
		switch f.Type {
		case "image":
			content.MsgType, content.FileName = event.MsgImage, "photo.jpg"
		case "gif":
			content.MsgType, content.FileName = event.MsgImage, "photo.gif"
		case "video":
			content.MsgType, content.FileName = event.MsgVideo, "video.mp4"
		case "audio":
			content.MsgType, content.FileName = event.MsgAudio, "voice-message.m4a"
			content.MSC3245Voice = &event.MSC3245Voice{}
		default:
			continue
		}
		content.Body = content.FileName
		id := strings.Join([]string{string(c.login.ID), chat, m.ID, strconv.Itoa(i)}, "/")
		uri, err := c.conn.br.Matrix.GenerateContentURI(ctx, networkid.MediaID(id))
		if err != nil {
			c.login.Log.Err(err).Msg("Could not make an address for a file")
			return nil
		}
		content.URL = uri
		part := &bridgev2.ConvertedMessagePart{Type: event.EventMessage, Content: content}
		if i > 0 {
			part.ID = networkid.PartID(strconv.Itoa(i))
		}
		parts = append(parts, part)
	}
	return parts
}

// Download fetches a file through the page, which decrypts it too.
func (s *Connector) Download(ctx context.Context, mediaID networkid.MediaID, _ map[string]string) (mediaproxy.GetMediaResponse, error) {
	id := strings.Split(string(mediaID), "/")
	if len(id) != 4 {
		return nil, fmt.Errorf("not an address of a Snapchat file")
	}
	index, err := strconv.Atoi(id[3])
	if err != nil {
		return nil, err
	}
	login := s.br.GetCachedUserLoginByID(networkid.UserLoginID(id[0]))
	if login == nil {
		return nil, bridgev2.ErrNotLoggedIn
	}
	c, ok := login.Client.(*client)
	if !ok {
		return nil, bridgev2.ErrNotLoggedIn
	}
	var file *struct {
		Type string `json:"type"`
		Data []byte `json:"data"`
	}
	if err = c.call(ctx, "file", args{"chat": id[1], "id": id[2], "index": index}, &file); err != nil {
		return nil, err
	}
	if file == nil || len(file.Data) == 0 {
		return nil, mautrix.MNotFound.WithMessage("This file is no longer in Snapchat")
	}
	if file.Type == "" {
		file.Type = http.DetectContentType(file.Data)
	}
	return &mediaproxy.GetMediaResponseData{
		Reader: io.NopCloser(bytes.NewReader(file.Data)), ContentType: file.Type, ContentLength: int64(len(file.Data)),
	}, nil
}
