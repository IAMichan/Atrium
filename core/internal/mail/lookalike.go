package mail

import (
	"slices"
	"strings"
	"unicode"

	"golang.org/x/net/idna"
	"golang.org/x/net/publicsuffix"
)

// Names that are imitated the most, for people here. The domains of people somebody writes with are
// added to these.
var imitated = []string{
	"paypal.com", "microsoft.com", "microsoftonline.com", "office.com", "outlook.com", "google.com", "gmail.com", "apple.com", "icloud.com", "amazon.com", "amazon.nl", "netflix.com",
	"facebook.com", "instagram.com", "whatsapp.com", "linkedin.com", "dropbox.com", "docusign.com", "adobe.com", "spotify.com", "booking.com", "airbnb.com", "coinbase.com", "binance.com",
	"rabobank.nl", "abnamro.nl", "snsbank.nl", "triodos.nl", "bunq.com", "revolut.com", "postnl.nl", "belastingdienst.nl", "digid.nl", "mijnoverheid.nl", "marktplaats.nl", "bol.com", "ziggo.nl", "odido.nl",
	"fedex.com", "deutschepost.de", "sparkasse.de", "mastercard.com",
}

// lookLike are letters of other scripts, and digits, that look like a Latin letter.
var lookLike = map[rune]string{
	'а': "a", 'е': "e", 'о': "o", 'р': "p", 'с': "c", 'у': "y", 'х': "x", 'і': "i", 'ї': "i", 'ј': "j", 'ѕ': "s", 'һ': "h", 'ԁ': "d", 'ԛ': "q", 'ԝ': "w", 'к': "k", 'м': "m", 'т': "t", 'в': "b", 'н': "h", 'ӏ': "l", 'ɡ': "g",
	'α': "a", 'ο': "o", 'ρ': "p", 'ν': "v", 'ι': "i", 'κ': "k", 'τ': "t", 'υ': "u", 'ε': "e", 'ı': "i", 'ł': "l", 'ø': "o",
	'0': "o", '1': "l", '3': "e", '5': "s",
}

// bones is a name reduced to how it looks.
func bones(label string) string {
	var b strings.Builder
	for _, r := range label {
		if s, ok := lookLike[r]; ok {
			b.WriteString(s)
			continue
		}
		b.WriteRune(plainLetter(r))
	}
	return strings.NewReplacer("rn", "m", "vv", "w", "cl", "d", "i", "l", "-", "").Replace(b.String())
}

// plainLetter takes accents away.
func plainLetter(r rune) rune {
	const with, without = "àáâãäåāăąçćčďèéêëēęěìíîïīğģĺľñńňòóôõöōőŕřśšşťùúûüūůűýÿžźż", "aaaaaaaaacccdeeeeeeeiiiiiggllnnnooooooorrssstuuuuuuuyyzzz"
	if i := slices.Index([]rune(with), r); i >= 0 {
		return rune(without[i])
	}
	return r
}

func isTop(top string) bool {
	_, known := publicsuffix.PublicSuffix("x." + top)
	return known || top == "example" // a name for tests and examples only
}

func label(domain string) string { l, _, _ := strings.Cut(domain, "."); return l }

// mixed says that one word has letters of two scripts, which no language does.
func mixed(word string) bool {
	latin, other := false, false
	for _, r := range word {
		switch {
		case unicode.Is(unicode.Latin, r):
			latin = true
		case unicode.IsLetter(r) && (unicode.Is(unicode.Cyrillic, r) || unicode.Is(unicode.Greek, r) || unicode.Is(unicode.Armenian, r) || unicode.Is(unicode.Cherokee, r)):
			other = true
		}
	}
	return latin && other
}

// lookalike gives the domain that a host pretends to be, or nothing.
func (c inspector) lookalike(host string) string {
	host = strings.ToLower(host)
	own := site(host)
	shown, err := idna.ToUnicode(own)
	if err != nil {
		shown = own
	}
	var known []string
	for _, k := range c.people {
		if d := site(domainOf(k.Email)); k.Sent > 0 && !slices.Contains(known, d) {
			known = append(known, d)
		}
	}
	if slices.Contains(known, own) || slices.Contains(imitated, own) {
		return ""
	}
	name := label(shown)
	for _, real := range slices.Concat(imitated, known) {
		is := label(real)
		if len(is) < 4 {
			continue
		}
		// paypal.com.login.example: the real domain as the start of another one.
		if strings.HasPrefix(host, real+".") || strings.Contains(host, "."+real+".") {
			return real
		}
		if name == is {
			continue // the same name in another country is mostly the same company
		}
		if bones(name) == bones(is) || len(is) >= 8 && oneOff(name, is) && slices.Contains(imitated, real) {
			return real
		}
	}
	if mixed(name) {
		return "a normal name"
	}
	return ""
}

// oneOff says that two words differ by one letter that was added, left out, changed or swapped.
func oneOff(a, b string) bool {
	x, y := []rune(a), []rune(b)
	if len(x) > len(y) {
		x, y = y, x
	}
	if len(y)-len(x) > 1 {
		return false
	}
	i := 0
	for i < len(x) && x[i] == y[i] {
		i++
	}
	if len(x) < len(y) {
		return slices.Equal(x[i:], y[i+1:])
	}
	if i == len(x) {
		return false
	}
	return slices.Equal(x[i+1:], y[i+1:]) || i+1 < len(x) && x[i] == y[i+1] && x[i+1] == y[i] && slices.Equal(x[i+2:], y[i+2:])
}
