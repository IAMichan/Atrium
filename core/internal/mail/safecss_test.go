package mail

import (
	"strings"
	"testing"

	"golang.org/x/net/html"
)

func TestAStyleLoadsNothingUnseen(t *testing.T) {
	t.Parallel()
	for _, style := range []string{
		`background:u\72l(http://192.168.1.1/a)`,
		`background:url("http://192.168.1.1/a b")`,
		`background:url(http://192.168.1.1/a`,
		`background:-webkit-image-set("http://192.168.1.1/a" 1x)`,
		`@import "http://192.168.1.1/a"; p{color:red}`,
	} {
		out := strings.ToLower((&cleaner{}).css(style))
		if strings.Contains(out, "url(") || strings.Contains(out, "image-set(") || strings.Contains(out, "@import") {
			t.Errorf("%s became %s", style, out)
		}
	}
	c := &cleaner{}
	if out := c.css(`color:red;background:url('https://example.com/a (1).png') no-repeat`); out != `color:red;background:url("https://example.com/a (1).png") no-repeat` || !c.remote {
		t.Errorf("%s", out)
	}
}

func TestLongRulesDoNotMakeAMailHuge(t *testing.T) {
	t.Parallel()
	rules := strings.Repeat("p{font-family:"+strings.Repeat("a", 4000)+"}", 400) + "p{color:" + strings.Repeat("b", 100_000) + "}"
	doc, err := html.Parse(strings.NewReader("<style>" + rules + "</style>" + strings.Repeat("<p>x", 20_000)))
	if err != nil {
		t.Fatal(err)
	}
	inlineStyles(doc)
	var b strings.Builder
	if err = html.Render(&b, doc); err != nil {
		t.Fatal(err)
	}
	if b.Len() > 3*maxSignatureHTML {
		t.Errorf("%d bytes", b.Len())
	}
}
