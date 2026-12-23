package handsfree

import (
	"regexp"
	"strings"
	"unicode"
	"unicode/utf8"

	"github.com/IAMichan/atrium/core/internal/model"
)

const (
	// shortText is how much of an answer is read before asking to go on: about 25 seconds.
	shortText = 420
	// longText is one piece of the rest.
	longText = 900
)

var (
	fence     = regexp.MustCompile("(?s)```.*?(?:```|$)")
	image     = regexp.MustCompile(`!\[[^\]]*\]\([^)]*\)`)
	mdLink    = regexp.MustCompile(`\[([^\]]+)\]\([^)\s]+\)`)
	address   = regexp.MustCompile(`(?i)\b(?:https?://|www\.)\S+`)
	tableRow  = regexp.MustCompile(`(?m)^\s*\|.*\|\s*$`)
	heading   = regexp.MustCompile(`(?m)^\s{0,3}#{1,6}\s+(.+?)\s*$`)
	bullet    = regexp.MustCompile(`(?m)^\s*(?:[-*+•]|\d+[.)])\s+`)
	quoted    = regexp.MustCompile(`(?m)^\s*>\s?`)
	emphasis  = regexp.MustCompile("(\\*\\*|__|~~|\\*|`)")
	underline = regexp.MustCompile(`(^|\s)_([^_\n]+)_($|[\s.,!?])`)
	manyDots  = regexp.MustCompile(`[ \t]*([.!?:;,])[ \t]*\.(?:\s|$)`)
	folders   = regexp.MustCompile(`(?:[A-Za-z]:)?(?:[\w.@~-]*[\\/]){2,}([\w.@-]+)`)
)

// aloud makes text fit to be read out: no markup, code, addresses or tables.
func (l Lang) aloud(s string) string {
	s = strings.ReplaceAll(s, "\r\n", "\n")
	s = fence.ReplaceAllString(s, l.say(" (een stuk code). ", " (a piece of code). "))
	s = image.ReplaceAllString(s, "")
	s = mdLink.ReplaceAllString(s, "$1")
	s = address.ReplaceAllString(s, l.say("een link", "a link"))
	s = tableRow.ReplaceAllString(s, "")
	s = quoted.ReplaceAllString(s, "")
	s = heading.ReplaceAllString(s, "$1.")
	s = bullet.ReplaceAllString(s, "")
	s = emphasis.ReplaceAllString(s, "")
	s = underline.ReplaceAllString(s, "$1$2$3")
	s = folders.ReplaceAllString(s, "$1")
	var out []string
	for _, line := range strings.Split(s, "\n") {
		if line = strings.TrimSpace(line); line == "" || fold(line) == "" && !strings.ContainsFunc(line, unicode.IsSymbol) {
			continue
		}
		out = append(out, ended(line))
	}
	s = strings.Join(strings.Fields(strings.Join(out, " ")), " ")
	return strings.TrimSpace(manyDots.ReplaceAllString(s+" ", "$1 "))
}

// ended puts a full stop where a voice has to take a breath.
func ended(s string) string {
	r, _ := utf8.DecodeLastRuneInString(s)
	if unicode.IsLetter(r) || unicode.IsDigit(r) || r == ')' || r == '"' {
		return s + "."
	}
	return s
}

// cut takes whole sentences from the front, up to about limit characters.
func cut(s string, limit int) (head, rest string) {
	if len(s) <= limit {
		return s, ""
	}
	at := 0
	for i := 0; i < limit; i++ {
		if (s[i] == '.' || s[i] == '!' || s[i] == '?') && s[i+1] == ' ' {
			at = i + 1
		}
	}
	if at < limit/4 {
		if at = strings.LastIndexByte(s[:limit], ' '); at <= 0 {
			for at = limit; !utf8.RuneStart(s[at]); at-- {
			}
		}
	}
	return strings.TrimSpace(s[:at]), strings.TrimSpace(s[at:])
}

// describe says what is in a message, also when that is not text.
func (l Lang) describe(m *model.Message) string {
	text := strings.TrimSpace(m.Text)
	if m.Deleted {
		return l.say("een verwijderd bericht.", "a deleted message.")
	}
	var parts []string
	kinds := map[string]int{}
	for _, a := range m.Attachments {
		if a.Voice {
			secs := (a.DurationMS + 500) / 1000
			if secs == 0 {
				parts = append(parts, l.say("een spraakbericht", "a voice message"))
			} else {
				parts = append(parts, l.say("een spraakbericht van ", "a voice message of ")+
					l.count(secs, "seconde", "seconden", "second", "seconds"))
			}
			continue
		}
		kinds[a.Kind]++
	}
	for _, k := range []struct{ kind, nl, nls, en, ens string }{
		{"image", "foto", "foto's", "photo", "photos"}, {"video", "video", "video's", "video", "videos"},
		{"audio", "geluidsbestand", "geluidsbestanden", "audio file", "audio files"},
		{"file", "bestand", "bestanden", "file", "files"}, {"sticker", "sticker", "stickers", "sticker", "stickers"},
	} {
		if n := kinds[k.kind]; n > 0 {
			parts = append(parts, l.count(n, k.nl, k.nls, k.en, k.ens))
		}
	}
	switch {
	case m.Poll != nil:
		options := make([]string, len(m.Poll.Options))
		for i, o := range m.Poll.Options {
			options[i] = o.Text
		}
		return l.say("een poll: ", "a poll: ") + ended(m.Poll.Question) + l.say(" Je kunt kiezen uit: ", " The options are: ") + strings.Join(options, ", ") + "."
	case m.Location != nil:
		return l.say("een locatie: ", "a location: ") + ended(cmpOr(m.Location.Name, text))
	case len(m.Contacts) > 0:
		return l.say("een contact: ", "a contact: ") + ended(m.Contacts[0].Name)
	case m.Kind == model.KindViewOnce:
		return l.say("een bericht dat je één keer kunt bekijken, op je telefoon.", "a view-once message, for your phone.")
	}
	if len(parts) == 0 {
		return l.aloud(text)
	}
	what := strings.Join(parts, l.say(" en ", " and "))
	if text == "" {
		return what + "."
	}
	return what + l.say(", met: ", ", with: ") + l.aloud(text)
}

func cmpOr(a, b string) string {
	if strings.TrimSpace(a) != "" {
		return a
	}
	return b
}

// name is a chat title without the emoji and symbols that a voice would read out.
func name(s string) string {
	s = strings.Join(strings.Fields(strings.Map(func(r rune) rune {
		if unicode.IsLetter(r) || unicode.IsDigit(r) || unicode.IsPunct(r) || unicode.IsSpace(r) || unicode.IsMark(r) && r != 0xFE0F || r == '+' {
			return r
		}
		return ' '
	}, s)), " ")
	if s == "" {
		return "?"
	}
	return s
}
