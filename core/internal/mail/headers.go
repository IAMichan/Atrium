package mail

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"net/url"
	"regexp"
	"slices"
	"strings"

	"github.com/emersion/go-imap/v2"
	"github.com/emersion/go-imap/v2/imapclient"
	"golang.org/x/net/publicsuffix"
)

// The headers that say what kind of mail something is. The envelope of IMAP does not have them, so
// they are asked for by name together with it, and nothing more.
var wantedHeaders = []string{
	"References", "List-Id", "List-Unsubscribe", "List-Unsubscribe-Post", "List-Post", "Precedence", "Auto-Submitted", "Authentication-Results",
}

var headerSection = &imap.FetchItemBodySection{Specifier: imap.PartSpecifierHeader, HeaderFields: wantedHeaders, Peek: true}

// headers is what they say.
type headers struct {
	refs []string
	list *listInfo
	auth []authResult
	auto bool
}

// listInfo is how a mailing list describes itself.
type listInfo struct {
	ID       string `json:"id,omitempty"`
	Name     string `json:"name,omitempty"`
	Web      string `json:"web,omitempty"`  // the https address to leave it
	Mail     string `json:"mail,omitempty"` // the mailto address
	OneClick bool   `json:"one_click,omitempty"`

	talk bool // people write to it, so every mail can have another sender
}

// authResult is one Authentication-Results header: what a server found when it checked the sender.
type authResult struct {
	By    string   `json:"by"`
	DMARC string   `json:"dmarc,omitempty"`
	SPF   string   `json:"spf,omitempty"`
	DKIM  string   `json:"dkim,omitempty"`
	Pass  []string `json:"pass,omitempty"` // the domains with a good DKIM signature
}

type field struct{ key, value string }

// fieldsOf reads header lines and joins the ones that were folded.
func fieldsOf(raw []byte) []field {
	var out []field
	if end := bytes.Index(raw, []byte("\r\n\r\n")); end >= 0 {
		raw = raw[:end] // the rest can be 25 MB of files
	}
	for line := range strings.Lines(string(raw)) {
		line = strings.TrimRight(line, "\r\n")
		if line == "" {
			break
		}
		if line[0] == ' ' || line[0] == '\t' {
			if len(out) > 0 {
				out[len(out)-1].value += " " + strings.TrimSpace(line)
			}
			continue
		}
		if k, v, ok := strings.Cut(line, ":"); ok {
			out = append(out, field{strings.ToLower(strings.TrimSpace(k)), strings.TrimSpace(v)})
		}
	}
	return out
}

var bracketed = regexp.MustCompile(`<([^<>\s]+)>`)

func inBrackets(value string) []string {
	var out []string
	for _, m := range bracketed.FindAllStringSubmatch(value, -1) {
		out = append(out, m[1])
	}
	return out
}

func readHeaders(raw []byte) headers {
	var h headers
	var l listInfo
	bulk, post := false, false
	for _, f := range fieldsOf(raw) {
		switch f.key {
		case "references":
			h.refs = inBrackets(f.value)
		case "list-id":
			bulk = true
			l.ID, l.Name = listID(f.value)
		case "list-unsubscribe":
			bulk = true
			l.Web, l.Mail = leaveAddresses(f.value)
		case "list-unsubscribe-post":
			post = strings.EqualFold(strings.ReplaceAll(f.value, " ", ""), "List-Unsubscribe=One-Click")
		case "list-post":
			l.talk = !strings.EqualFold(f.value, "NO")
		case "precedence":
			v := strings.ToLower(f.value)
			bulk = bulk || v == "bulk" || v == "list" || v == "junk"
		case "auto-submitted":
			h.auto = !strings.HasPrefix(strings.ToLower(f.value), "no")
		case "authentication-results":
			if len(h.auth) < 6 {
				h.auth = append(h.auth, readAuth(f.value))
			}
		}
	}
	if bulk && !(h.auto && l == listInfo{}) { // an out of office can say "bulk" too
		l.OneClick = post && strings.HasPrefix(strings.ToLower(l.Web), "https://")
		h.list = &l
	}
	return h
}

func listID(value string) (id, name string) {
	if d, err := words.DecodeHeader(value); err == nil {
		value = d
	}
	value = oneLine(value)
	open := strings.LastIndexByte(value, '<')
	if open < 0 {
		return clip(strings.ToLower(value), 200), ""
	}
	id, _, _ = strings.Cut(value[open+1:], ">")
	return clip(strings.ToLower(strings.TrimSpace(id)), 200), clip(strings.Trim(value[:open], ` "`), 100)
}

// leaveAddresses picks the web address and the mail address of a List-Unsubscribe.
func leaveAddresses(value string) (web, mail string) {
	for _, m := range regexp.MustCompile(`<([^<>]+)>`).FindAllStringSubmatch(value, 20) {
		raw := strings.Join(strings.Fields(m[1]), "") // folding can put a space in the middle
		u, err := url.Parse(raw)
		if err != nil || len(raw) > 4000 {
			continue
		}
		switch strings.ToLower(u.Scheme) {
		case "https":
			if !strings.HasPrefix(strings.ToLower(web), "https:") && u.Host != "" {
				web = raw
			}
		case "http":
			if web == "" && u.Host != "" {
				web = raw
			}
		case "mailto":
			if mail == "" {
				mail = raw
			}
		}
	}
	return web, mail
}

// withoutComments takes the (comments) out of a header, also nested ones and quoted text aside.
func withoutComments(v string) string {
	var b strings.Builder
	depth, quoted := 0, false
	for i := 0; i < len(v); i++ {
		c := v[i]
		switch {
		case c == '\\' && i+1 < len(v) && (depth > 0 || quoted):
			i++
			continue
		case c == '"' && depth == 0:
			quoted = !quoted
			continue
		case c == '(' && !quoted:
			depth++
		case c == ')' && !quoted && depth > 0:
			depth--
			continue
		}
		if depth == 0 {
			b.WriteByte(c)
		}
	}
	return b.String()
}

// readAuth reads an Authentication-Results header (RFC 8601).
func readAuth(value string) authResult {
	var out authResult
	for i, part := range strings.Split(withoutComments(value), ";") {
		words := strings.Fields(strings.ToLower(part))
		if len(words) == 0 {
			continue
		}
		method, result, ok := strings.Cut(words[0], "=")
		if !ok {
			if i == 0 {
				out.By = clip(words[0], 200)
			}
			continue
		}
		switch method {
		case "dmarc":
			if out.DMARC == "" {
				out.DMARC = clip(result, 20)
			}
		case "spf":
			if out.SPF == "" {
				out.SPF = clip(result, 20)
			}
		case "dkim":
			if out.DKIM == "" || result == "pass" {
				out.DKIM = clip(result, 20)
			}
			if result != "pass" {
				continue
			}
			for _, w := range words[1:] {
				k, v, _ := strings.Cut(w, "=")
				if k == "header.d" || k == "header.i" {
					v = v[strings.LastIndexByte(v, '@')+1:]
					if v != "" && len(v) < 254 && !slices.Contains(out.Pass, v) {
						out.Pass = append(out.Pass, v)
					}
				}
			}
		}
	}
	return out
}

// site is the part of a host that somebody registered: news.shop.co.uk is of shop.co.uk.
func site(host string) string {
	host = strings.TrimSuffix(strings.ToLower(host), ".")
	if s, err := publicsuffix.EffectiveTLDPlusOne(host); err == nil {
		return s
	}
	return host
}

func domainOf(email string) string {
	return strings.ToLower(email[strings.LastIndexByte(email, '@')+1:])
}

func (m *Message) apply(h headers) {
	m.headed, m.references, m.list, m.auth, m.auto = true, h.refs, h.list, h.auth, h.auto
	m.List = h.list != nil
}

// listKey is the same for all mail of one list. For a newsletter that is the sender; a list where
// people talk with each other has many senders and one id.
func (m *Message) listKey() string {
	switch {
	case m.list == nil:
		return ""
	case m.list.talk && m.list.ID != "":
		return "list:" + m.list.ID
	}
	return strings.ToLower(m.From.Email)
}

// chain gives the messages before this one, for an answer to it (RFC 5322, 3.6.4).
func (m *Message) chain() []string {
	if len(m.references) == 0 && m.inReplyTo != "" {
		return []string{m.inReplyTo}
	}
	return m.references
}

// root is the message a conversation started with, as far as this message knows.
func (m *Message) root() string {
	if len(m.references) > 0 {
		return m.references[0]
	}
	if m.inReplyTo != "" {
		return m.inReplyTo
	}
	return m.messageID
}

// key finds a message back after everything is fetched again.
func (m *Message) key() string {
	if m.messageID != "" {
		return m.messageID
	}
	return "id:" + m.ID
}

func jsonOrNone[T any](v T, none bool) string {
	if none {
		return ""
	}
	return asJSON(v)
}

// headerBytes finds the headers in an answer. Some servers name them back in another order.
func headerBytes(m *imapclient.FetchMessageBuffer) []byte {
	if b := m.FindBodySection(headerSection); b != nil {
		return b
	}
	for _, s := range m.BodySection {
		if s.Section != nil && s.Section.Specifier == imap.PartSpecifierHeader {
			return s.Bytes
		}
	}
	return nil
}

const headBatch = 200

// fetchHeads gets the headers of mail that an older version of Atrium stored without them.
func (w *worker) fetchHeads(ctx context.Context) (more bool, err error) {
	var folderID string
	err = w.s.db.r.QueryRowContext(ctx, `SELECT folder_id FROM messages WHERE mailbox_id = ? AND headed = 0 LIMIT 1`, w.box.ID).Scan(&folderID)
	if errors.Is(err, sql.ErrNoRows) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	f, err := w.s.db.folder(ctx, folderID)
	if err != nil {
		return false, err
	}
	rows, err := w.s.db.r.QueryContext(ctx, `SELECT `+messageCols+` FROM messages x WHERE x.mailbox_id = ? AND x.headed = 0 AND x.folder_id = ? LIMIT ?`, w.box.ID, folderID, headBatch)
	if err != nil {
		return false, err
	}
	list, err := scanMessages(rows)
	if err != nil || len(list) == 0 {
		return false, err
	}
	if err = w.openFor(ctx, f, list...); err != nil {
		return false, err
	}
	got, err := w.c.Fetch(uidsOf(list), &imap.FetchOptions{UID: true, Envelope: true, BodySection: []*imap.FetchItemBodySection{headerSection}}).Collect()
	if err != nil {
		return false, err
	}
	byUID := map[uint32]*imapclient.FetchMessageBuffer{}
	for _, g := range got {
		byUID[uint32(g.UID)] = g
	}
	err = w.s.db.tx(ctx, func(tx *sql.Tx) error {
		for i := range list {
			m := &list[i]
			// One that the server does not give is marked too, or this would go on forever.
			if g := byUID[m.uid]; g != nil {
				refs := m.references
				m.apply(readHeaders(headerBytes(g)))
				if len(m.references) == 0 {
					m.references = refs
				}
				if g.Envelope != nil && len(g.Envelope.InReplyTo) > 0 {
					m.inReplyTo = g.Envelope.InReplyTo[0]
				}
			}
			if _, err := tx.ExecContext(ctx, `UPDATE messages SET headed = 1, refs = ?, reply_to_msg = ?, thread = ?, list_key = ?, list = ?, auth = ?, auto = ? WHERE id = ?`,
				strings.Join(m.references, " "), m.inReplyTo, m.root(), m.listKey(), jsonOrNone(m.list, m.list == nil), jsonOrNone(m.auth, len(m.auth) == 0), m.auto, m.ID); err != nil {
				return err
			}
		}
		return nil
	})
	return err == nil, err
}

// loadHeaders reads what is stored about the kind of mail.
func (d *db) loadHeaders(ctx context.Context, m *Message) error {
	var list, auth string
	if err := d.r.QueryRowContext(ctx, `SELECT list, auth FROM messages WHERE id = ?`, m.ID).Scan(&list, &auth); err != nil {
		return missing(err)
	}
	m.list, m.auth = nil, nil
	if list != "" {
		m.list = &listInfo{}
		_ = json.Unmarshal([]byte(list), m.list)
	}
	if auth != "" {
		_ = json.Unmarshal([]byte(auth), &m.auth)
	}
	return nil
}
