package mail

import (
	"io"
	"regexp"
	"slices"
	"strings"

	"golang.org/x/net/html"
	"golang.org/x/net/html/atom"
)

// HTML has a rule that a stranger can use against the computer. When <b> is still open and a new
// paragraph starts, the parser makes a new <b> in there. With hundreds of them open, every <p> of three
// characters becomes hundreds of elements: a mail of 100 kB took gigabytes of memory. So this counts
// first how much a mail can become, and takes the rule away from one that can become too much.

// maxReopened is how many elements the parser may add by that rule. Real newsletters stay far below it.
const maxReopened = 500_000

// maxRootTags is for <html> and <body>. A mail has one of each; the parser adds up the attributes of
// all of them, slower with every next one.
const maxRootTags = 100

// reopens are the elements with that rule (the "formatting" elements of the HTML standard).
var reopens = map[atom.Atom]bool{
	atom.A: true, atom.B: true, atom.Big: true, atom.Code: true, atom.Em: true, atom.Font: true, atom.I: true,
	atom.Nobr: true, atom.S: true, atom.Small: true, atom.Strike: true, atom.Strong: true, atom.Tt: true, atom.U: true,
}

const plainPrefix = "atrium-"

var (
	reopenTag = regexp.MustCompile(`(?i)<(/?)(a|b|big|code|em|font|i|nobr|s|small|strike|strong|tt|u)([\s/>])`)
	rootTag   = regexp.MustCompile(`(?i)<(?:html|body)[\s/>]`)
	// otherRules are the parts where the parser cuts the text into tags in another way than reopened does.
	otherRules = regexp.MustCompile(`(?i)<(?:svg|math|select|template|frameset|noscript|!\[cdata\[)`)
)

// parseHTML is html.Parse for HTML of strangers. Every parse of a mail goes through here.
func parseHTML(source string) (*html.Node, error) {
	if len(rootTag.FindAllStringIndex(source, maxRootTags+1)) > maxRootTags {
		return nil, errWild
	}
	if reopened(source) <= maxReopened {
		return html.Parse(strings.NewReader(source))
	}
	// Under another name they are elements like any other, which the parser opens once. Only a mail that
	// closes them in the wrong order can look a little different.
	doc, err := html.Parse(strings.NewReader(reopenTag.ReplaceAllString(source, "<${1}"+plainPrefix+"${2}${3}")))
	if err != nil {
		return nil, err
	}
	eachElement(doc, func(n *html.Node) {
		if name, ok := strings.CutPrefix(n.Data, plainPrefix); ok && reopens[atom.Lookup([]byte(name))] {
			n.Data, n.DataAtom = name, atom.Lookup([]byte(name))
		}
	})
	return doc, nil
}

var errWild = invalid("The formatting of this mail could not be read")

// reopened gives the most elements that the parser can add by the rule above. It never says too few: an
// element only counts as closed when nothing but text, pictures and more of its kind stood in between.
// Otherwise the parser may have ignored the closing tag. The parser itself keeps at most three that are
// the same, and one link.
func reopened(source string) int {
	if otherRules.MatchString(source) {
		return len(reopenTag.FindAllStringIndex(source, -1)) * strings.Count(source, "<")
	}
	type element struct {
		tag atom.Atom
		as  string // the whole tag
	}
	z := html.NewTokenizer(strings.NewReader(source))
	left, same, total := 0, map[string]int{}, 0
	var open []element
	for total <= maxReopened {
		kind := z.Next()
		switch kind {
		case html.ErrorToken:
			if z.Err() != io.EOF {
				return maxReopened + 1
			}
			return total
		case html.TextToken:
			total += left + len(open)
		case html.StartTagToken, html.SelfClosingTagToken, html.EndTagToken:
			as := string(z.Raw())
			name, _ := z.TagName()
			tag := atom.Lookup(name)
			switch {
			case kind == html.EndTagToken && reopens[tag]:
				for i := len(open) - 1; i >= 0; i-- {
					if open[i].tag == tag {
						open = slices.Delete(open, i, i+1)
						break
					}
				}
				continue
			case reopens[tag]:
				total += left + len(open)
				open = append(open, element{tag, as})
				continue
			case tag == atom.Br, tag == atom.Img, tag == atom.Span:
			default:
				for _, e := range open {
					most := 3
					if e.tag == atom.A {
						e.as, most = "a", 1
					}
					if same[e.as] < most {
						same[e.as]++
						left++
					}
				}
				open = open[:0]
			}
			total += left + len(open)
		}
	}
	return total
}
