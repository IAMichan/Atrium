package t3code

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"net/http"
	"path"
	"slices"
	"strings"

	"maunium.net/go/mautrix"
	"maunium.net/go/mautrix/bridgev2"
	"maunium.net/go/mautrix/bridgev2/networkid"
	"maunium.net/go/mautrix/event"
	"maunium.net/go/mautrix/mediaproxy"
)

const (
	maxImage = 10 << 20
	// maxFile is what fits through T3 Connect.
	maxFile = 50 << 20
)

// imageTypes are the ones that an agent can look at. Others go as a file.
var imageTypes = []string{"image/jpeg", "image/png", "image/gif", "image/webp"}

var _ bridgev2.DirectMediableNetwork = (*Connector)(nil)

// SetUseDirectMedia is there for the interface: files always come in after their message.
func (s *Connector) SetUseDirectMedia() {}

func (c *client) filePart(ctx context.Context, f *attachment) *bridgev2.ConvertedMessagePart {
	if f.ID == "" {
		return nil
	}
	content := &event.MessageEventContent{
		MsgType: event.MsgFile, Body: f.Name, FileName: f.Name, Info: &event.FileInfo{MimeType: f.Mime, Size: int(f.Size)},
	}
	if slices.Contains(imageTypes, f.Mime) {
		content.MsgType = event.MsgImage
	}
	uri, err := c.conn.br.Matrix.GenerateContentURI(ctx, networkid.MediaID(strings.Join([]string{string(c.login.ID), f.ID, f.Mime, f.Name}, "\n")))
	if err != nil {
		c.login.Log.Err(err).Msg("Could not make an address for a file")
		return nil
	}
	content.URL = uri
	return &bridgev2.ConvertedMessagePart{Type: event.EventMessage, Content: content}
}

// Download fetches a file of a message.
func (s *Connector) Download(ctx context.Context, mediaID networkid.MediaID, _ map[string]string) (mediaproxy.GetMediaResponse, error) {
	id := strings.SplitN(string(mediaID), "\n", 4)
	if len(id) != 4 {
		return nil, errors.New("not an address of a file of T3 Code")
	}
	login := s.br.GetCachedUserLoginByID(networkid.UserLoginID(id[0]))
	if login == nil {
		return nil, bridgev2.ErrNotLoggedIn
	}
	c, ok := login.Client.(*client)
	if !ok {
		return nil, bridgev2.ErrNotLoggedIn
	}
	w, err := c.current()
	if err != nil {
		return nil, err
	}
	resource := map[string]string{"_tag": "attachment", "attachmentId": id[1], "disposition": "attachment"}
	if id[2] != "" {
		resource["mimeType"] = id[2]
	}
	if id[3] != "" {
		resource["fileName"] = id[3]
	}
	var out struct {
		URL string `json:"relativeUrl"`
	}
	if err = w.ask(ctx, "assets.createUrl", map[string]any{"resource": resource}, &out); err != nil {
		var no *refusal
		if errors.As(err, &no) {
			return nil, mautrix.MNotFound.WithMessage("This file is no longer in T3 Code")
		}
		return nil, err
	}
	req, err := c.request(ctx, http.MethodGet, out.URL, nil)
	if err != nil {
		return nil, err
	}
	res, err := c.link.client.Do(req)
	if err != nil {
		return nil, noAnswer(err)
	}
	if res.StatusCode != http.StatusOK {
		_ = res.Body.Close()
		if res.StatusCode == http.StatusNotFound {
			return nil, mautrix.MNotFound.WithMessage("This file is no longer in T3 Code")
		}
		return nil, fmt.Errorf("T3 Code did not give the file: %s", res.Status)
	}
	return &mediaproxy.GetMediaResponseData{Reader: res.Body, ContentType: id[2], ContentLength: max(res.ContentLength, 0)}, nil
}

// request makes a request to an address that T3 Code just gave. It has its own signature, so the
// token stays out of it.
func (c *client) request(ctx context.Context, method, relative string, body []byte) (*http.Request, error) {
	if !strings.HasPrefix(relative, "/") || strings.HasPrefix(relative, "//") {
		return nil, errors.New("T3 Code gave an address that does not look right")
	}
	req, err := http.NewRequestWithContext(ctx, method, c.link.credentials().Address+relative, bytes.NewReader(body))
	if err != nil {
		return nil, err
	}
	return req, checkAddress(req.URL, c.link.server)
}

func (c *client) upload(ctx context.Context, content *event.MessageEventContent) (*attachment, error) {
	data, err := c.conn.br.Bot.DownloadMedia(ctx, content.URL, content.File)
	if err != nil {
		return nil, err
	}
	mime := "application/octet-stream"
	if content.Info != nil && content.Info.MimeType != "" {
		mime, _, _ = strings.Cut(content.Info.MimeType, ";")
	}
	f := &attachment{Type: "file", Name: path.Base(strings.ReplaceAll(content.GetFileName(), "\\", "/")), Mime: mime, Size: int64(len(data))}
	if f.Name == "" || f.Name == "." || f.Name == "/" {
		f.Name = "file"
	}
	if r := []rune(f.Name); len(r) > 200 {
		f.Name = string(r[len(r)-200:])
	}
	if slices.Contains(imageTypes, mime) && len(data) <= maxImage {
		f.Type = "image"
	}
	if len(data) == 0 || len(data) > maxFile {
		return nil, errors.New("T3 Code takes files up to 50 MB")
	}
	w, err := c.current()
	if err != nil {
		return nil, err
	}
	var out struct {
		ID  string `json:"attachmentId"`
		URL string `json:"relativeUrl"`
	}
	if err = w.ask(ctx, "attachments.createUploadUrl", map[string]any{
		"type": f.Type, "name": f.Name, "mimeType": f.Mime, "sizeBytes": f.Size,
	}, &out); err != nil {
		return nil, err
	}
	req, err := c.request(ctx, http.MethodPost, out.URL, data)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Content-Type", f.Mime)
	if err = c.link.send(req, nil); err != nil {
		return nil, err
	}
	f.ID = out.ID
	return f, nil
}
