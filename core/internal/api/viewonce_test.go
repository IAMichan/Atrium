package api_test

import (
	"bytes"
	"encoding/json"
	"mime/multipart"
	"net/http"
	"testing"

	"github.com/IAMichan/atrium/core/internal/model"
)

func TestSendViewOnce(t *testing.T) {
	t.Parallel()
	ts := serve(t)
	send := func(chat *model.Chat, name string, fields map[string]string) (int, model.Message) {
		t.Helper()
		var body bytes.Buffer
		mw := multipart.NewWriter(&body)
		_ = mw.WriteField("view_once", "true")
		for k, v := range fields {
			_ = mw.WriteField(k, v)
		}
		part, _ := mw.CreateFormFile("file", name)
		_, _ = part.Write([]byte("x"))
		_ = mw.Close()
		req, _ := http.NewRequest("POST", ts.URL+"/v1/chats/"+chat.ID+"/messages", &body)
		req.Header.Set("Authorization", "Bearer "+token)
		req.Header.Set("Content-Type", mw.FormDataContentType())
		res, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		var msg model.Message
		_ = json.NewDecoder(res.Body).Decode(&msg)
		return res.StatusCode, msg
	}
	var chats struct {
		Chats []*model.Chat `json:"chats"`
	}
	if code := call(t, ts, "GET", "/v1/chats?limit=200", nil, &chats); code != 200 {
		t.Fatalf("chats: %d", code)
	}
	seen := map[string]bool{}
	for _, c := range chats.Chats {
		if seen[c.Network] || c.ReadOnly || c.Kind != "dm" || !c.Capabilities.Attachments {
			continue
		}
		seen[c.Network] = true
		can := len(c.Capabilities.ViewOnce) > 0
		code, msg := send(c, "p.jpg", nil)
		if can && (code != 200 || msg.Kind != model.KindViewOnce || len(msg.Attachments) != 0) || !can && code != 400 {
			t.Errorf("%s: a photo: %d %+v", c.Network, code, msg)
		}
		if code, _ = send(c, "notes.txt", nil); code != 400 {
			t.Errorf("%s: a document: %d", c.Network, code)
		}
		if code, _ = send(c, "p.jpg", map[string]string{"caption": "Look"}); can && (code == 200) == c.Capabilities.ViewOncePlain {
			t.Errorf("%s: with a caption: %d", c.Network, code)
		}
	}
	if !seen["whatsapp"] || !seen["signal"] {
		t.Errorf("networks: %v", seen)
	}
}
