package api_test

import (
	"net/http"
	"testing"

	"github.com/IAMichan/atrium/core/internal/mail"
)

func TestWritingFromAWebMailbox(t *testing.T) {
	t.Parallel()
	ts, _, hub := serveMail(t)
	box, other, gmail := addWebBox(t, ts, "outlook", "org"), addWebBox(t, ts, "outlook", "two"), addWebBox(t, ts, "gmail-web", "g")
	refuse := ""
	jobs := webPage(t, ts, hub, func(mail.Job) map[string]any {
		if refuse != "" {
			return map[string]any{"error": refuse, "maybe_sent": true}
		}
		return map[string]any{"data": map[string]any{"done": true, "signature": "page"}}
	})
	ann := []map[string]string{{"email": "ann@example.com"}}
	id := mail.WebID(box, "AAQ/b+c==")
	answer := map[string]any{"mailbox_id": box, "to": ann, "subject": "Re: Plan", "text": "Yes", "html": "<p>Yes</p>", "reply_to_id": id, "reply_all": true}

	if status := call(t, ts, "POST", "/v1/mail/send", answer, nil); status >= 300 {
		t.Fatalf("answer: %d", status)
	}
	seen := jobs()
	if len(seen) != 1 {
		t.Fatalf("%d jobs", len(seen))
	}
	j := seen[0]
	if j.Action != mail.JobSend || j.Key != "AAQ/b+c==" || !j.ReplyAll || len(j.Mail.To) != 1 || j.Mail.Subject != "" || j.Mail.HTML != "" || j.Mail.ReplyTo != "" || j.Mail.Text != "Yes" {
		t.Errorf("answer: %+v %+v", j, j.Mail)
	}
	if status := call(t, ts, "POST", "/v1/mail/drafts", answer, nil); status >= 300 {
		t.Errorf("draft: %d", status)
	}
	if seen = jobs(); len(seen) != 1 || seen[0].Action != mail.JobDraft || len(seen[0].Mail.To) != 0 {
		t.Errorf("draft: %+v", seen)
	}
	if status := call(t, ts, "POST", "/v1/mail/send", map[string]any{"mailbox_id": box, "to": ann, "subject": "Plan", "text": "Hi"}, nil); status >= 300 {
		t.Errorf("new mail: %d", status)
	}
	if seen = jobs(); len(seen) != 1 || seen[0].Key != "" || seen[0].Mail.Subject != "Plan" {
		t.Errorf("new mail: %+v", seen)
	}
	for what, change := range map[string]map[string]any{
		"nobody":           {"to": nil},
		"another mailbox":  {"mailbox_id": other},
		"no text":          {"text": " ", "html": ""},
		"Gmail on the web": {"mailbox_id": gmail, "reply_to_id": mail.WebID(gmail, "k")},
		"files":            {"files": []map[string]string{{"name": "a.txt", "type": "text/plain", "data": "aGk="}}},
		"files of a mail":  {"forward_id": id},
	} {
		body := map[string]any{}
		for k, v := range answer {
			body[k] = v
		}
		for k, v := range change {
			body[k] = v
		}
		if status, text := failing(t, ts, "/v1/mail/send", body); status != http.StatusBadRequest {
			t.Errorf("%s: %d %s", what, status, text)
		}
	}
	if seen = jobs(); len(seen) != 0 {
		t.Errorf("a job after all: %+v", seen)
	}
	refuse = "It did not show that the mail was sent"
	if status, _ := failing(t, ts, "/v1/mail/send", answer); status != http.StatusConflict {
		t.Errorf("not sure: %d", status)
	}
}
