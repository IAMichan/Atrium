package mail

import (
	"context"
	"encoding/base64"
	"fmt"
	"net/http"
	"regexp"
	"slices"
	"strings"

	"golang.org/x/net/html"
	"golang.org/x/net/html/atom"
)

// A mail that is written with formatting. The app edits HTML that needs nothing from elsewhere: the
// pictures in it are data: addresses. Only on its way out they become parts of the mail.

const (
	// laterSrc keeps the address of a picture from the internet while the mail is being written.
	// Loading it would tell the sender of the old mail that somebody is answering.
	laterSrc = "data-later-src"
	noPixel  = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7"
	// maxEditPictures is for all pictures in a mail that is answered; the rest stays behind.
	maxEditPictures = 15 << 20
)

var writtenPicture = regexp.MustCompile(`^data:(image/(?:png|jpeg|gif|webp));base64,(.+)$`)

// EditHTML gives the formatted text of a message for the editor, or nothing when it has none.
func (s *Service) EditHTML(ctx context.Context, id string) (string, error) {
	m, err := s.Get(ctx, id)
	if err != nil || strings.TrimSpace(m.html) == "" {
		return "", err
	}
	doc, err := html.Parse(strings.NewReader(m.html))
	if err != nil {
		return "", nil // nested too deep; the plain text is there
	}
	size, known := 0, map[string]string{}
	c := &cleaner{inline: func(cid string) string {
		cid = strings.ToLower(strings.TrimSpace(cid))
		if had, ok := known[cid]; ok {
			return had
		}
		known[cid] = ""
		for _, a := range slices.Concat(m.inside, m.Attachments) {
			if a.CID == "" || !strings.EqualFold(a.CID, cid) {
				continue
			}
			_, raw, err := s.File(ctx, m.ID, a.Part)
			if err != nil || size+len(raw) > maxEditPictures {
				continue
			}
			if kind := http.DetectContentType(raw); slices.Contains([]string{"image/png", "image/jpeg", "image/gif", "image/webp"}, kind) {
				size += len(raw)
				known[cid] = "data:" + kind + ";base64," + base64.StdEncoding.EncodeToString(raw)
				break
			}
		}
		return known[cid]
	}}
	c.walk(doc, 0)
	eachElement(doc, func(n *html.Node) {
		if n.DataAtom != atom.Img {
			return
		}
		for i, a := range n.Attr {
			if a.Key == "src" && remoteURL.MatchString(a.Val) {
				n.Attr[i].Val = noPixel
				n.Attr = append(n.Attr, html.Attribute{Key: laterSrc, Val: a.Val})
				return
			}
		}
	})
	return innerHTML(doc, true), nil
}

// writtenHTML makes what somebody wrote in the editor ready to send, with its pictures apart.
func writtenHTML(source, domain string) (string, []inlinePicture, error) {
	doc, err := html.Parse(strings.NewReader(source))
	if err != nil {
		return "", nil, invalid("The formatting of this mail could not be read")
	}
	(&cleaner{inline: func(string) string { return "" }}).walk(doc, 0)
	var pictures []inlinePicture
	known := map[string]string{}
	eachElement(doc, func(n *html.Node) {
		later, kept := "", n.Attr[:0]
		for _, a := range n.Attr {
			switch {
			case a.Key == laterSrc:
				if remoteURL.MatchString(a.Val) {
					later = a.Val
				}
				continue
			case strings.HasPrefix(a.Key, "data-"), a.Key == "contenteditable", a.Key == "target", a.Key == "rel":
				continue
			}
			kept = append(kept, a)
		}
		n.Attr = kept
		for i, a := range n.Attr {
			if n.DataAtom != atom.Img || a.Key != "src" {
				continue
			}
			if later != "" {
				n.Attr[i].Val = later
				continue
			}
			m := writtenPicture.FindStringSubmatch(a.Val)
			if m == nil {
				continue
			}
			cid := known[a.Val]
			if cid == "" {
				raw, err := base64.StdEncoding.DecodeString(m[2])
				if err != nil {
					continue
				}
				cid = newID("image") + "@" + domain
				known[a.Val] = cid
				pictures = append(pictures, inlinePicture{cid, fmt.Sprintf("image-%d", len(pictures)+1), m[1], raw})
			}
			n.Attr[i].Val = "cid:" + cid
		}
	})
	return innerHTML(doc, false), pictures, nil
}

func eachElement(n *html.Node, do func(*html.Node)) {
	for child := n.FirstChild; child != nil; child = child.NextSibling {
		if child.Type == html.ElementNode {
			do(child)
		}
		eachElement(child, do)
	}
}

// innerHTML renders what is in the body. With styles the style sheets of the head come first: the editor
// writes those out on the elements.
func innerHTML(doc *html.Node, styles bool) string {
	var b strings.Builder
	var body *html.Node
	var sheets []*html.Node
	eachElement(doc, func(n *html.Node) {
		if n.DataAtom == atom.Body && body == nil {
			body = n
		}
		if n.DataAtom == atom.Style {
			sheets = append(sheets, n)
		}
	})
	for _, n := range sheets {
		if styles {
			_ = html.Render(&b, n)
		}
		n.Parent.RemoveChild(n)
	}
	if body == nil {
		return ""
	}
	for child := body.FirstChild; child != nil; child = child.NextSibling {
		if html.Render(&b, child) != nil {
			return ""
		}
	}
	return strings.TrimSpace(b.String())
}
