package mail

import (
	"fmt"
	"runtime"
	"strings"
	"testing"
	"time"

	"golang.org/x/net/html"
)

func manyTags(format string, n int) string {
	var b strings.Builder
	for i := range n {
		fmt.Fprintf(&b, format, i)
	}
	return b.String()
}

// A small mail must not become gigabytes in memory, whatever way it hides its open elements.
func TestASmallMailStaysSmall(t *testing.T) {
	many := strings.Repeat("<p>x", 60_000)
	for name, page := range map[string]string{
		"open":        "<p>" + manyTags("<b id=%d>", 450) + many,
		"upper case":  "<p>" + manyTags("<B\nid=%d>", 450) + many,
		"few":         "<p>" + manyTags("<b id=%d>", 60) + strings.Repeat("<p>", 400_000),
		"wrong close": manyTags("<b id=%d><table><tr><td></b></td></tr></table>", 450) + many,
		"outside":     manyTags("<td><b id=%d></td>", 450) + many,
		"thead":       manyTags("<table><b id=%d><thead><td></tbody></b></td></table>", 450) + many,
		"svg":         manyTags("<svg><title><b id=%d></b></title></svg>", 450) + many,
		"svg style":   "<svg><style>" + manyTags("<b id=%d>", 450) + many,
		"svg comment": "<svg><p><style><!--</style>" + manyTags("<b id=%d>", 450) + many,
		"cdata":       manyTags("<b id=%d><svg><![CDATA[></svg></b>]]>", 450) + many,
		"select":      manyTags("<b id=%d><select></b></select>", 450) + many,
		"links":       manyTags("<a href=//x/%d><table><tr><td></a>", 100) + many,
		"span":        manyTags("<span><b id=%d></span>", 450) + many,
		"body":        manyTags("<body a%d=1>", 60_000),
	} {
		t.Run(name, func(t *testing.T) {
			var before, after runtime.MemStats
			runtime.ReadMemStats(&before)
			start := time.Now()
			out, _ := cleanHTML(page, func(string) string { return "" })
			runtime.ReadMemStats(&after)
			if used := (after.TotalAlloc - before.TotalAlloc) >> 20; used > 700 || len(out) > 60<<20 || time.Since(start) > 20*time.Second {
				t.Errorf("%d kB took %d MB and %s, and became %d MB", len(page)>>10, used, time.Since(start), len(out)>>20)
			}
		})
	}
}

// The count is never lower than what the parser really adds.
func TestReopenedIsNeverTooLow(t *testing.T) {
	pieces := []string{"<b id=1>", "<b id=2>", "<i>", "</i>", "</b>", "<a href=x>", "</a>", "<p>", "</p>", "x", "<table>", "</table>", "<tr>", "</tr>",
		"<td>", "</td>", "<thead>", "</tbody>", "<caption>", "</caption>", "<span>", "</span>", "<div>", "</div>", "<br>", "<object>", "</object>",
		"<style><!--</style>", "<title>", "</title>", "<li>", "<button>", "</button>", "<h1>", "</h2>", "<font color=red>", "</font>"}
	count := func(page string) (n int) {
		doc, err := html.Parse(strings.NewReader(page))
		if err != nil {
			return 0
		}
		eachElement(doc, func(e *html.Node) {
			if reopens[e.DataAtom] {
				n++
			}
		})
		return n
	}
	seed := uint32(1)
	for range 15_000 {
		var b strings.Builder
		for range 14 {
			seed = seed*1664525 + 1013904223
			b.WriteString(pieces[int(seed>>8)%len(pieces)])
		}
		page := b.String()
		written := len(reopenTag.FindAllString(page, -1)) - strings.Count(page, "</b>") - strings.Count(page, "</i>") - strings.Count(page, "</a>") - strings.Count(page, "</font>")
		if added := count(page) - written; added > reopened(page) {
			t.Fatalf("%s\nadds %d, counted %d", page, added, reopened(page))
		}
	}
}

// What a normal mail looks like does not change, and one that is too much keeps its formatting.
func TestParseKeepsTheFormatting(t *testing.T) {
	row := `<tr><td style="padding:4px"><a href="https://example.com/%d"><img src="cid:x"></a><p><b>Title %d</b> and <i>more</i></p><font color="red"><div>text</div></font></td></tr>`
	var b strings.Builder
	b.WriteString("<html><body><table>")
	for i := range 400 {
		fmt.Fprintf(&b, row, i, i)
	}
	b.WriteString("</table></body></html>")
	page := b.String()
	if n := reopened(page); n > maxReopened {
		t.Errorf("a normal newsletter counts as too much: %d", n)
	}
	wild := "<p>" + manyTags(`<b id=%d></b>`, 5) + `<p><b>bold</b> <a href="https://example.com">link</a></p><svg></svg>` + manyTags("<i>%d</i>", 2000)
	if reopened(wild) <= maxReopened {
		t.Fatal("this has to take the other way")
	}
	out, _ := cleanHTML(wild, func(string) string { return "" })
	for _, want := range []string{"<b>bold</b>", `<a href="https://example.com" target="_blank" rel="noopener noreferrer">link</a>`, "<i>7</i>"} {
		if !strings.Contains(out, want) {
			t.Errorf("no %s in it", want)
		}
	}
	if strings.Contains(out, plainPrefix) {
		t.Error("the other names must not stay")
	}
}
