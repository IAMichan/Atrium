package mail

import (
	"slices"
	"strings"
	"testing"

	"github.com/emersion/go-imap/v2"
)

// ofParts is a mail of several parts, each with its own headers.
func ofParts(parts ...string) string {
	return "From: Jan <jan@example.com>\r\nMIME-Version: 1.0\r\nContent-Type: multipart/mixed; boundary=b1\r\n\r\n--b1\r\n" +
		strings.Join(parts, "\r\n--b1\r\n") + "\r\n--b1--\r\n"
}

func TestTextOfOldAndSloppyPrograms(t *testing.T) {
	const from = "From: Jan <jan@example.com>\r\n"
	for name, c := range map[string]struct{ raw, text, html string }{
		"no character set":     {from + "Content-Type: text/plain\r\n\r\nCaf\xe9 cr\xe8me \x80 5", "Café crème € 5", ""},
		"no type":              {from + "\r\nCaf\xe9", "Café", ""},
		"says us-ascii":        {from + "Content-Type: text/plain; charset=us-ascii\r\n\r\nCaf\xe9", "Café", ""},
		"says utf-8":           {from + "Content-Type: text/plain; charset=utf-8\r\n\r\nCaf\xe9", "Café", ""},
		"unknown set":          {from + "Content-Type: text/plain; charset=x-user\r\n\r\nCaf\xe9", "Café", ""},
		"utf-8 with a mistake": {from + "Content-Type: text/plain; charset=utf-8\r\n\r\nCafé \xe9", "Café �", ""},
		"the page says it":     {from + "Content-Type: text/html\r\n\r\n<meta charset=windows-1251><p>\xc4\xe0</p>", "", "<meta charset=windows-1251><p>Да</p>"},
		"mistake in the type":  {from + "Content-Type: text/html; charset=iso-8859-1; foo\r\n\r\n<p>Caf\xe9</p>", "", "<p>Café</p>"},
		"mistake in the parts": {from + "Content-Type: multipart/mixed; boundary=\"b\"; foo\r\n\r\n--b\r\nContent-Type: text/plain\r\n\r\nHello\r\n--b--", "Hello", ""},
		"from a mailbox file":  {">From jan@example.com Mon Mar  2 10:00:00 2026\r\n" + from + "Content-Type: text/plain\r\n\r\nHello", "Hello", ""},
		"flowed": {from + "Content-Type: text/plain; format=flowed\r\n\r\nThis is a long line that was \r\nbroken.\r\n From here\r\n> One \r\n> two\r\n>> Three\r\n\r\n-- \r\nJan",
			"This is a long line that was broken.\nFrom here\n> One two\n>> Three\n\n-- \nJan", ""},
		"flowed, delsp": {from + "Content-Type: text/plain; format=flowed; delsp=yes\r\n\r\nhttps://example.com/a \r\nbc", "https://example.com/abc", ""},
		"text, then a note in HTML": {ofParts("Content-Type: text/plain\r\n\r\nPrice < 5", "Content-Type: text/html\r\n\r\n<p>Private</p>"),
			"Price < 5\nPrivate", `<div style="white-space:pre-wrap">Price &lt; 5</div>` + "\n<p>Private</p>"},
		"HTML, then a note in text": {ofParts("Content-Type: text/html\r\n\r\n<p>Hello</p>", "Content-Type: text/plain\r\n\r\nOf the list"),
			"Hello\nOf the list", "<p>Hello</p>" + `<div style="white-space:pre-wrap">Of the list</div>` + "\n"},
		"two versions": {strings.Replace(ofParts("Content-Type: text/plain\r\n\r\nHello", "Content-Type: text/html\r\n\r\n<p>Hello</p>"), "mixed", "alternative", 1), "Hello", "<p>Hello</p>"},
	} {
		if p := parse([]byte(c.raw)); p.text != c.text || p.html != c.html {
			t.Errorf("%s:\n%q\n%q\nwant\n%q\n%q", name, p.text, p.html, c.text, c.html)
		}
	}
}

func TestFileNames(t *testing.T) {
	for _, c := range []struct{ headers, want string }{
		{"Content-Disposition: attachment; filename=\"offer; final.pdf\"", "offer; final.pdf"},
		{"Content-Disposition: attachment; filename=offer 2026.pdf", "offer 2026.pdf"},
		{"Content-Disposition: attachment; filename*=utf-8''Pr%C3%BCfung.pdf", "Prüfung.pdf"},
		{"Content-Disposition: attachment; filename*=iso-8859-1'de'Pr%FCfung.pdf; filename=Prufung.pdf", "Prüfung.pdf"},
		{"Content-Disposition: attachment; filename*0*=windows-1252''Pr%FC;\r\n filename*1=\"fung 5%25\";\r\n filename*2*=.pdf", "Prüfung 5%25.pdf"},
		{"Content-Disposition: attachment; filename*0=\"a long \"; filename*1=\"name.pdf\"", "a long name.pdf"},
		{"Content-Disposition: attachment; filename=\"=?iso-8859-1?Q?Pr=FCfung=2Epdf?=\"", "Prüfung.pdf"},
		{"Content-Disposition: attachment; filename=\"Pr\xfcfung.pdf\"", "Prüfung.pdf"},
		{"Content-Disposition: attachment; filename=\"C:\\temp\\new.pdf\"", "new.pdf"},
		{"Content-Disposition: attachment; filename*=utf-8''..%2F..%2Fetc%2Fpasswd", "passwd"},
		{"Content-Disposition: attachment; filename=\"say \\\"hi\\\".pdf\"", "say hi.pdf"},
		{"Content-Disposition: attachment", "file.pdf"},
	} {
		p := parse([]byte(ofParts("Content-Type: text/plain\r\n\r\nHello", "Content-Type: application/pdf\r\n"+c.headers+"\r\n\r\nx")))
		if len(p.files) != 1 || p.files[0].Name != c.want || p.files[0].Type != "application/pdf" {
			t.Errorf("%s gave %+v", c.headers, p.files)
		}
	}
	// The same from the structure that a server gives, which keeps the parameters as they were sent.
	files := filesOf(&imap.BodyStructureSinglePart{Type: "application", Subtype: "pdf", Extended: &imap.BodyStructureSinglePartExt{
		Disposition: &imap.BodyStructureDisposition{Value: "attachment", Params: map[string]string{"filename*": "iso-8859-1''Pr%FCfung.pdf"}},
	}})
	if len(files) != 1 || files[0].Name != "Prüfung.pdf" {
		t.Errorf("%+v", files)
	}
}

// A mail that is too large to fetch whole gets the same text as another.
func TestALargeMailInPieces(t *testing.T) {
	p := startProvider(t)
	s := open(t, t.TempDir())
	p.deliver(t, "INBOX", "Subject: Large\n"+strings.ReplaceAll(ofParts("Content-Type: text/plain; format=flowed\r\n\r\nOne \r\nline Caf\xe9", "Content-Type: text/html\r\n\r\n<p>Private</p>",
		"Content-Type: application/pdf\r\nContent-Disposition: attachment\r\n\r\n"+strings.Repeat("x", wholeMax)), "\r\n", "\n"))
	p.add(t, s)
	eventually(t, "the mail", func() bool { return len(s.mustList(t, Query{})) == 1 })
	m, err := s.Get(t.Context(), s.mustList(t, Query{})[0].ID)
	if err != nil || m.Text != "One line Café\nPrivate" || !strings.Contains(m.html, "Café") || !strings.Contains(m.html, "Private") {
		t.Fatalf("%+v %v", m, err)
	}
}

func TestFoldersInOtherLanguages(t *testing.T) {
	p := startProvider(t)
	for _, name := range []string{"Sent", "Trash", "Drafts"} {
		if err := p.user.Delete(name); err != nil {
			t.Fatal(err)
		}
	}
	for _, name := range []string{"Éléments envoyés", "Corbeille", "Brouillons", "Archives", "Courrier indésirable"} {
		if err := p.user.Create(name, &imap.CreateOptions{}); err != nil {
			t.Fatal(err)
		}
	}
	s := open(t, t.TempDir())
	box := p.add(t, s)
	roles := map[string]string{}
	eventually(t, "the folders", func() bool {
		list, err := s.Folders(t.Context(), box.ID)
		for _, f := range list {
			roles[f.Role] = f.Name
		}
		return err == nil && len(list) == 6
	})
	for role, name := range map[string]string{RoleSent: "Éléments envoyés", RoleTrash: "Corbeille", RoleDrafts: "Brouillons", RoleArchive: "Archives", RoleJunk: "Courrier indésirable"} {
		if roles[role] != name {
			t.Errorf("%s is %q", role, roles[role])
		}
	}
}

func TestSearchWithOnlyASignBetweenWords(t *testing.T) {
	p := startProvider(t)
	s := open(t, t.TempDir())
	p.deliver(t, "INBOX", plainMail("jan@example.com", "Offer – price €", "Hello"))
	p.add(t, s)
	eventually(t, "the mail", func() bool { return len(s.mustList(t, Query{})) == 1 })
	for _, q := range []string{"offer – price", "offer €", `"offer – price"`, "subject:offer –"} {
		if n := len(s.mustList(t, Query{Text: q})); n != 1 {
			t.Errorf("%s finds %d", q, n)
		}
	}
}

// refsOf gives what a mail that was sent says about its conversation.
func refsOf(t *testing.T, raw []byte) (string, []string) {
	t.Helper()
	reply, refs := "", []string(nil)
	for _, f := range fieldsOf(raw) {
		switch f.key {
		case "in-reply-to":
			reply = strings.Join(inBrackets(f.value), " ")
		case "references":
			refs = inBrackets(f.value)
		}
	}
	return reply, refs
}

func TestAnAnswerStaysInItsConversation(t *testing.T) {
	p := startProvider(t)
	s := open(t, t.TempDir())
	// Some programs only say which mail they answer.
	p.deliver(t, "INBOX", "In-Reply-To: <first@example.com>\n"+plainMail("Jan <jan@example.com>", "Second", "Hello"))
	box := p.add(t, s)
	eventually(t, "the mail", func() bool { return len(s.mustList(t, Query{})) == 1 })
	second := s.mustList(t, Query{})[0]
	to := []Address{{Email: "jan@example.com"}}
	want := []string{"first@example.com", "Second@example.com"}
	check := func(what string, n int) {
		t.Helper()
		eventually(t, what, func() bool { return p.sentCount() == n })
		p.mu.Lock()
		defer p.mu.Unlock()
		if reply, refs := refsOf(t, p.sent[n-1]); reply != "Second@example.com" || !slices.Equal(refs, want) {
			t.Errorf("%s: %q %q", what, reply, refs)
		}
	}
	answer := Outgoing{MailboxID: box.ID, To: to, Subject: "Re: Second", Text: "Yes", ReplyTo: second.ID}
	if err := s.Send(t.Context(), answer); err != nil {
		t.Fatal(err)
	}
	check("an answer", 1)
	if _, err := s.Schedule(t.Context(), answer, 0); err != nil {
		t.Fatal(err)
	}
	check("a planned answer", 2)

	// A draft that somebody goes on with, here or with an agent, is still that answer.
	id, err := s.SaveDraft(t.Context(), answer)
	if err != nil {
		t.Fatal(err)
	}
	for range 3 {
		if _, id, err = s.ReplaceDraft(t.Context(), id, Outgoing{Text: "Yes, please"}); err != nil {
			t.Fatal(err)
		}
	}
	draft := Outgoing{MailboxID: box.ID, To: to, Subject: "Re: Second", Text: "Yes, please", DraftID: id}
	if err := s.Send(t.Context(), draft); err != nil {
		t.Fatal(err)
	}
	check("a draft", 3)
	if _, err := s.Schedule(t.Context(), draft, 0); err != nil {
		t.Fatal(err)
	}
	check("a planned draft", 4)
	draft.DraftID = "gone"
	if err := s.Send(t.Context(), draft); err != nil {
		t.Errorf("without the draft: %v", err)
	}
}
