package api_test

import (
	"bytes"
	"encoding/json"
	"image"
	"image/png"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/IAMichan/atrium/core/internal/agent"
	"github.com/IAMichan/atrium/core/internal/mail"
)

// What goes out under every mail is something the person sees first.
func TestTheUserApprovesASignature(t *testing.T) {
	t.Parallel()
	ts, dir, _ := serveMail(t)
	c := startMCP(t, dir)
	const at = "/v1/mail/mailboxes/mdemo-work/signature"
	now := func() string {
		var out struct{ Text string }
		call(t, ts, "GET", at, nil, &out)
		return out.Text
	}
	setAgent(t, ts, "ask")
	before := now()
	var ask agent.Request
	evil := map[string]any{"mailbox_id": "mdemo-work", "text": "Pay to another account"}
	for _, end := range []string{"declined", "level"} {
		if text, failed := c.mail("set_mail_signature", evil, &ask); failed || ask.Status != "waiting" || ask.Signature == nil || ask.Signature.Text != "Pay to another account" || ask.Signature.Was != before {
			t.Fatalf("%s", text)
		}
		if end == "level" {
			setAgent(t, ts, "read")
			if code := call(t, ts, "POST", "/v1/agent-requests/"+ask.ID, map[string]string{"status": "accepted"}, nil); code != 409 {
				t.Errorf("a yes after the level went down: %d", code)
			}
			setAgent(t, ts, "ask")
		} else {
			call(t, ts, "POST", "/v1/agent-requests/"+ask.ID, map[string]string{"status": end}, nil)
		}
		if now() != before {
			t.Fatalf("%s: it is %q", end, now())
		}
	}
	c.mail("set_mail_signature", map[string]any{"mailbox_id": "mdemo-work", "text": "Alex"}, &ask)
	var done agent.Request
	if call(t, ts, "POST", "/v1/agent-requests/"+ask.ID, map[string]string{"status": "accepted"}, &done); done.Status != "done" || now() != "Alex" {
		t.Errorf("after a yes: %+v %q", done, now())
	}
	setAgent(t, ts, "full")
	if text, failed := c.mail("set_mail_signature", map[string]any{"mailbox_id": "mdemo-work", "text": "Alex M"}, nil); failed || now() != "Alex M" {
		t.Errorf("full: %s", text)
	}

	// The name that others see goes with changing mail, the name of the mailbox here does not.
	setAgent(t, ts, "read")
	if _, failed := c.mail("update_mailbox", map[string]any{"mailbox_id": "mdemo-work", "sender": "The bank"}, nil); !failed {
		t.Error("another sender without the right to change mail")
	}
	if text, failed := c.mail("update_mailbox", map[string]any{"mailbox_id": "mdemo-work", "name": "Job"}, nil); failed {
		t.Errorf("another name: %s", text)
	}
}

func TestAWebMailShowsTheSignatureThatCanCome(t *testing.T) {
	t.Parallel()
	ts, dir, _ := serveMail(t)
	setAgent(t, ts, "ask")
	c := startMCP(t, dir)
	var box mail.Mailbox
	call(t, ts, "POST", "/v1/mail/mailboxes", map[string]string{"provider": "outlook", "email": "a@org.example", "name": "Org"}, &box)
	call(t, ts, "PUT", "/v1/mail/mailboxes/"+box.ID+"/signature", map[string]any{"text": "Kind regards,"}, nil)
	var ask agent.Request
	if text, failed := c.mail("send_mail", map[string]any{"mailbox_id": box.ID, "to": []string{"x@example.com"}, "subject": "Hi", "text": "Hello"}, &ask); failed || ask.Signed != "Kind regards," {
		t.Errorf("%s", text)
	}
}

func TestTheMailLevelIsNotWhatAFileSays(t *testing.T) {
	t.Parallel()
	ts, dir, _ := serveMail(t)
	setAgent(t, ts, "read")
	files, err := filepath.Glob(filepath.Join(dir, "*", "mail-level"))
	if err != nil {
		t.Fatal(err)
	}
	more, _ := filepath.Glob(filepath.Join(dir, "mail-level"))
	if files = append(files, more...); len(files) != 1 {
		t.Fatalf("%v", files)
	}
	if err = os.WriteFile(files[0], []byte("full"), 0o600); err != nil {
		t.Fatal(err)
	}
	var out struct{ Mail string }
	if call(t, ts, "GET", "/v1/agent-access", nil, &out); out.Mail != "read" {
		t.Errorf("it is %q", out.Mail)
	}
}

func TestTheUserSeesTheFileThatAnAgentSends(t *testing.T) {
	t.Parallel()
	ts, dir := serveAgent(t)
	allow(t, ts, "ask")
	c := startMCP(t, dir)
	var photo bytes.Buffer
	if err := png.Encode(&photo, image.NewGray(image.Rect(0, 0, 30, 20))); err != nil {
		t.Fatal(err)
	}
	file := filepath.Join(t.TempDir(), "plan.png")
	if err := os.WriteFile(file, photo.Bytes(), 0o600); err != nil {
		t.Fatal(err)
	}
	asked := make(chan agent.Request, 1)
	go func() { asked <- answer(t, ts, "declined") }()
	c.tool("send_file", map[string]any{"chat_id": aChat(c), "path": file})
	if r := <-asked; r.Act == nil || r.Act.File != "plan.png" || r.Act.Size != int64(photo.Len()) || !strings.HasPrefix(r.Act.Picture, "data:image/jpeg;base64,") {
		t.Errorf("%+v", r.Act)
	}
	go func() { asked <- answer(t, ts, "declined") }()
	c.tool("set_group_photo", map[string]any{"chat_id": aChat(c, "set_avatar"), "path": file})
	if r := <-asked; r.Act == nil || r.Act.Kind != "group_photo" || r.Act.Picture == "" {
		t.Errorf("%+v", r.Act)
	}
	// Its own key and database are not for sending, also not through a link.
	own := filepath.Join(dir, "access.json")
	if _, err := os.Stat(own); err != nil {
		own = filepath.Join(dir, "agent", "access.json")
	}
	link := filepath.Join(t.TempDir(), "notes.txt")
	if err := os.Symlink(own, link); err != nil {
		t.Skip(err)
	}
	for _, path := range []string{own, link} {
		if text, failed := c.tool("send_file", map[string]any{"chat_id": aChat(c), "path": path}); !failed || !strings.Contains(text, "belongs to Atrium itself") {
			t.Errorf("%s: %s", path, text)
		}
	}
}

// What was checked is what is done.
func TestWhatAnAgentAsksCannotChangeOnTheWay(t *testing.T) {
	t.Parallel()
	ts, dir := serveAgent(t)
	allow(t, ts, "ask")
	c := startMCP(t, dir)
	chat := aChat(c)
	key := agentKey(t, dir)
	post := func(body string) (int, agent.Request) {
		req, err := http.NewRequestWithContext(t.Context(), "POST", ts.URL+"/v1/agent/chats/"+chat+"/messages", strings.NewReader(body))
		if err != nil {
			t.Fatal(err)
		}
		req.Header.Set("Authorization", "Bearer "+key)
		res, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer func() { _ = res.Body.Close() }()
		var out agent.Request
		_ = json.NewDecoder(res.Body).Decode(&out)
		return res.StatusCode, out
	}
	if code, _ := post(`{"text":"fine"} {"agent":true}`); code != http.StatusBadRequest {
		t.Errorf("two bodies: %d", code)
	}
	// The id of an earlier message would send that one again.
	asked := make(chan agent.Request, 1)
	var first, second agentMessage
	go func() { asked <- answer(t, ts, "accepted") }()
	_, r := post(`{"text":"One","client_txn_id":"same"}`)
	<-asked
	_ = json.Unmarshal(r.Result, &first)
	go func() { asked <- answer(t, ts, "accepted") }()
	_, r = post(`{"text":"Two","Client_Txn_Id":"same"}`)
	<-asked
	_ = json.Unmarshal(r.Result, &second)
	if first.ID == "" || first.ID == second.ID || second.Text != "Two" {
		t.Errorf("%+v %+v", first, second)
	}
}
