package t3code

import (
	"html"
	"regexp"
	"strings"
)

// Agents write Markdown. A chat knows bold, italic, code, quotes and links; headings, lists and
// tables become lines that read the same without them.

var (
	mdFence   = regexp.MustCompile("^\\s*(```+|~~~+)")
	mdHeading = regexp.MustCompile(`^\s{0,3}#{1,6}\s+(.+?)\s*#*\s*$`)
	mdBullet  = regexp.MustCompile(`^(\s*)[-*+]\s+(.*)$`)
	mdTask    = regexp.MustCompile(`^\[([ xX])\]\s+(.*)$`)
	mdNumber  = regexp.MustCompile(`^(\s*)(\d{1,4}[.)]\s+.*)$`)
	mdRule    = regexp.MustCompile(`^\s{0,3}([-*_])(\s*[-*_]){2,}\s*$`)

	mdCode   = regexp.MustCompile("(`+)([^\\n]+?)(`+)")
	mdLink   = regexp.MustCompile(`!?\[([^\]\n]+)\]\((https?://[^\s)]+)\)`)
	mdRef    = regexp.MustCompile(`!?\[([^\]\n]+)\]\(<?[^)\n]+>?\)`)
	mdBare   = regexp.MustCompile(`https?://[^\s<>()\x01]+[^\s<>()\x01.,;:!?'"*_]`)
	mdBold   = regexp.MustCompile(`\*\*(\S|\S[^\n]*?\S)\*\*`)
	mdItalic = regexp.MustCompile(`(^|[^\w*])\*([^\s*]|[^\s*][^*\n]*?[^\s*])\*($|[^\w*])`)
	mdUnder  = regexp.MustCompile(`(^|[^\w])_([^\s_]|[^\s_][^_\n]*?[^\s_])_($|[^\w])`)
	mdStrike = regexp.MustCompile(`~~(\S|\S[^~\n]*?\S)~~`)
)

// rich turns Markdown into the HTML that a chat can show.
func rich(text string) string {
	var out strings.Builder
	var lines []string
	flush := func() {
		if len(lines) > 0 {
			out.WriteString(strings.Join(lines, "<br>"))
			lines = nil
		}
	}
	src := strings.Split(strings.ReplaceAll(strings.ReplaceAll(text, "\r\n", "\n"), "\x01", ""), "\n")
	for i := 0; i < len(src); i++ {
		line := src[i]
		if m := mdFence.FindStringSubmatch(line); m != nil {
			var code []string
			for i++; i < len(src) && !strings.HasPrefix(strings.TrimSpace(src[i]), m[1]); i++ {
				code = append(code, src[i])
			}
			flush()
			out.WriteString("<pre><code>" + html.EscapeString(strings.Join(code, "\n")) + "</code></pre>")
			continue
		}
		if isTable(line) {
			var rows []string
			for ; i < len(src) && isTable(src[i]); i++ {
				rows = append(rows, strings.TrimSpace(src[i]))
			}
			i--
			flush()
			out.WriteString("<pre>" + html.EscapeString(strings.Join(rows, "\n")) + "</pre>")
			continue
		}
		if q, ok := strings.CutPrefix(strings.TrimLeft(line, " "), ">"); ok {
			quote := []string{inline(strings.TrimPrefix(q, " "))}
			for i+1 < len(src) {
				q, ok = strings.CutPrefix(strings.TrimLeft(src[i+1], " "), ">")
				if !ok {
					break
				}
				quote = append(quote, inline(strings.TrimPrefix(q, " ")))
				i++
			}
			flush()
			out.WriteString("<blockquote>" + strings.Join(quote, "<br>") + "</blockquote>")
			continue
		}
		switch {
		case mdRule.MatchString(line):
			lines = append(lines, "———")
		case mdHeading.MatchString(line):
			title := mdHeading.FindStringSubmatch(line)[1]
			lines = append(lines, "<strong>"+inline(strings.ReplaceAll(title, "**", ""))+"</strong>")
		case mdBullet.MatchString(line):
			m := mdBullet.FindStringSubmatch(line)
			mark, rest := "• ", m[2]
			if t := mdTask.FindStringSubmatch(rest); t != nil {
				mark, rest = "☐ ", t[2]
				if t[1] != " " {
					mark = "☑ "
				}
			}
			lines = append(lines, indent(m[1])+mark+inline(rest))
		case mdNumber.MatchString(line):
			m := mdNumber.FindStringSubmatch(line)
			lines = append(lines, indent(m[1])+inline(m[2]))
		default:
			lines = append(lines, inline(strings.TrimRight(line, " ")))
		}
	}
	flush()
	return out.String()
}

func isTable(line string) bool {
	line = strings.TrimSpace(line)
	return len(line) > 2 && strings.HasPrefix(line, "|") && strings.HasSuffix(line, "|")
}

// indent keeps the depth of a list, which HTML would swallow.
func indent(space string) string {
	return strings.Repeat("\u00a0", min(len(strings.ReplaceAll(space, "\t", "    ")), 12))
}

func inline(s string) string {
	var kept []string
	keep := func(asHTML string) string {
		kept = append(kept, asHTML)
		return "\x01" + string(rune(0xE000+len(kept)-1)) + "\x01"
	}
	s = mdCode.ReplaceAllStringFunc(s, func(m string) string {
		p := mdCode.FindStringSubmatch(m)
		if len(p[1]) != len(p[3]) {
			return m
		}
		return keep("<code>" + html.EscapeString(p[2]) + "</code>")
	})
	link := func(address, label string) string {
		return keep(`<a href="` + html.EscapeString(address) + `">` + label + `</a>`)
	}
	s = mdLink.ReplaceAllStringFunc(s, func(m string) string {
		p := mdLink.FindStringSubmatch(m)
		return link(p[2], html.EscapeString(p[1]))
	})
	// A link to a file on that computer leads nowhere from here.
	s = mdRef.ReplaceAllString(s, "$1")
	s = mdBare.ReplaceAllStringFunc(s, func(m string) string { return link(m, html.EscapeString(m)) })
	s = html.EscapeString(s)
	s = mdBold.ReplaceAllString(s, "<strong>$1</strong>")
	s = mdStrike.ReplaceAllString(s, "<del>$1</del>")
	for range 2 { // neighbours share the character between them
		s = mdItalic.ReplaceAllString(s, "$1<em>$2</em>$3")
		s = mdUnder.ReplaceAllString(s, "$1<em>$2</em>$3")
	}
	for i := len(kept) - 1; i >= 0; i-- {
		s = strings.ReplaceAll(s, "\x01"+string(rune(0xE000+i))+"\x01", kept[i])
	}
	return s
}
