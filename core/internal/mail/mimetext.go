package mail

import (
	"html"
	"net/url"
	"strconv"
	"strings"
	"unicode/utf8"

	htmlcharset "golang.org/x/net/html/charset"
	"golang.org/x/text/encoding/charmap"
)

// The ways in which programs write text and names that the libraries for mail leave out.

// readable is for text without its character set, or with a wrong one. When it is not UTF-8, it is
// what the page itself says, or else the set of Windows for Western Europe, as in browsers.
func readable(text string) string {
	if utf8.ValidString(text) {
		return text
	}
	for i := 0; i < len(text); {
		_, n := utf8.DecodeRuneInString(text[i:])
		if n > 1 {
			return text // UTF-8 with a mistake in it
		}
		i += n
	}
	enc, name, _ := htmlcharset.DetermineEncoding([]byte(text), "")
	if name == "utf-8" {
		enc = charmap.Windows1252
	}
	if out, err := enc.NewDecoder().String(text); err == nil {
		return out
	}
	return text
}

// unflow joins the lines that a program broke to keep them short (RFC 3676): one with a space at the
// end goes on in the next, when that is a quote just as deep.
func unflow(text string, delSpace bool) string {
	var out []string
	flows, depth := false, 0
	for line := range strings.SplitSeq(strings.ReplaceAll(text, "\r\n", "\n"), "\n") {
		rest := strings.TrimLeft(line, ">")
		quotes := len(line) - len(rest)
		rest = strings.TrimPrefix(rest, " ")
		signature := rest == "-- "
		joins := flows && quotes == depth && !signature
		flows, depth = strings.HasSuffix(rest, " ") && !signature, quotes
		if flows && delSpace {
			rest = rest[:len(rest)-1]
		}
		if joins {
			out[len(out)-1] += rest
			continue
		}
		if quotes > 0 {
			rest = strings.TrimRight(strings.Repeat(">", quotes)+" "+rest, " ")
			if flows && !delSpace {
				rest += " "
			}
		}
		out = append(out, rest)
	}
	return strings.Join(out, "\n")
}

// textPage is plain text as a part of a page.
func textPage(text string) string {
	return `<div style="white-space:pre-wrap">` + html.EscapeString(text) + "</div>\n"
}

// headerParams reads a header with parameters. One with a mistake in it still counts for the rest.
func headerParams(value string) (kind string, params map[string]string) {
	params = map[string]string{}
	for i, part := range cutParams(value) {
		if i == 0 {
			kind = strings.ToLower(strings.TrimSpace(part))
			continue
		}
		k, v, ok := strings.Cut(part, "=")
		k = strings.ToLower(strings.TrimSpace(k))
		if _, twice := params[k]; !ok || twice {
			continue
		}
		v = strings.TrimSpace(v)
		if inner, quoted := strings.CutPrefix(v, `"`); quoted {
			v = unquote(inner)
		}
		params[k] = v
	}
	return kind, params
}

// cutParams cuts at each ; that is not between quotes.
func cutParams(value string) []string {
	var out []string
	from, quoted := 0, false
	for i := 0; i < len(value); i++ {
		switch c := value[i]; {
		case c == '\\' && quoted:
			i++
		case c == '"':
			quoted = !quoted
		case c == ';' && !quoted:
			out = append(out, value[from:i])
			from = i + 1
		}
	}
	return append(out, value[from:])
}

// unquote gives what is before the closing quote. A \ before anything but a quote or another \ stays,
// because old programs put whole Windows paths in here.
func unquote(value string) string {
	var b strings.Builder
	for i := 0; i < len(value) && value[i] != '"'; i++ {
		if value[i] == '\\' && i+1 < len(value) && (value[i+1] == '"' || value[i+1] == '\\') {
			i++
		}
		b.WriteByte(value[i])
	}
	return b.String()
}

// fileName finds the name of a file in the parameters of its two headers.
func fileName(disposition, kind map[string]string) string {
	return decodeName(param(disposition, "filename"), param(kind, "name"))
}

// param gives a parameter, also when it is cut in pieces or says its character set (RFC 2231).
func param(params map[string]string, name string) string {
	raw, coded := params[name+"*"]
	var b strings.Builder
	for i := 0; raw == "" && i < maxParts; i++ {
		key := name + "*" + strconv.Itoa(i)
		piece, ok := params[key+"*"]
		if ok {
			coded = true
		} else if piece, ok = params[key]; !ok {
			break
		} else {
			piece = strings.ReplaceAll(piece, "%", "%25") // only the coded pieces have escapes
		}
		b.WriteString(piece)
	}
	if raw == "" {
		raw = b.String()
	}
	if raw == "" {
		return params[name]
	}
	set := ""
	if parts := strings.SplitN(raw, "'", 3); coded && len(parts) == 3 {
		set, raw = parts[0], parts[2]
	}
	if plain, err := url.PathUnescape(raw); err == nil {
		raw = plain
	}
	return decodeText([]byte(raw), "", set)
}
