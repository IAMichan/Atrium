package handsfree

import (
	"strconv"
	"strings"
	"unicode"
)

// Lang is the language Atrium speaks. It understands both, whatever this says.
type Lang string

const (
	Dutch   Lang = "nl"
	English Lang = "en"
)

// say picks the sentence in the language that is spoken.
func (l Lang) say(nl, en string) string {
	if l == Dutch {
		return nl
	}
	return en
}

// count is a number with the right noun.
func (l Lang) count(n int, nlOne, nlMore, enOne, enMore string) string {
	one, more := nlOne, nlMore
	if l != Dutch {
		one, more = enOne, enMore
	}
	if n == 1 {
		return l.say("één ", "one ") + one
	}
	return strconv.Itoa(n) + " " + more
}

var plain = strings.NewReplacer(
	"á", "a", "à", "a", "ä", "a", "â", "a", "ã", "a", "å", "a", "ç", "c", "é", "e", "è", "e", "ë", "e", "ê", "e",
	"í", "i", "ì", "i", "ï", "i", "î", "i", "ñ", "n", "ó", "o", "ò", "o", "ö", "o", "ô", "o", "õ", "o", "ø", "o",
	"ú", "u", "ù", "u", "ü", "u", "û", "u", "ý", "y", "ÿ", "y", "š", "s", "ž", "z", "ł", "l", "ß", "ss", "’", "", "'", "",
)

// fold makes text comparable: lower case letters and digits without accents, one space between words.
func fold(s string) string {
	s = plain.Replace(strings.ToLower(s))
	return strings.Join(strings.FieldsFunc(s, func(r rune) bool { return !unicode.IsLetter(r) && !unicode.IsDigit(r) }), " ")
}

var numbers = map[string]int{
	"een": 1, "one": 1, "a": 1, "an": 1, "twee": 2, "two": 2, "drie": 3, "three": 3, "vier": 4, "four": 4, "vijf": 5, "five": 5,
	"zes": 6, "six": 6, "zeven": 7, "seven": 7, "acht": 8, "eight": 8, "negen": 9, "nine": 9, "tien": 10, "ten": 10,
	"elf": 11, "eleven": 11, "twaalf": 12, "twelve": 12, "dertien": 13, "veertien": 14, "vijftien": 15, "fifteen": 15,
	"zestien": 16, "zeventien": 17, "achttien": 18, "negentien": 19, "twintig": 20, "twenty": 20, "dertig": 30, "thirty": 30,
	"veertig": 40, "forty": 40, "vijfenveertig": 45, "vijftig": 50, "fifty": 50, "zestig": 60, "sixty": 60,
}

func number(word string) (int, bool) {
	if n, err := strconv.Atoi(word); err == nil {
		return n, n >= 0
	}
	n, ok := numbers[fold(word)]
	return n, ok
}

// emojis are the reactions people say by name.
var emojis = map[string]string{
	"duim": "👍", "duimpje": "👍", "duim omhoog": "👍", "duimpje omhoog": "👍", "thumbs up": "👍", "thumb": "👍", "like": "👍",
	"duim omlaag": "👎", "duimpje omlaag": "👎", "thumbs down": "👎",
	"hart": "❤️", "hartje": "❤️", "heart": "❤️", "rood hart": "❤️", "rood hartje": "❤️", "love": "❤️",
	"lach": "😂", "lachen": "😂", "lachend": "😂", "lachende emoji": "😂", "lachende smiley": "😂", "tranen van het lachen": "😂", "laugh": "😂", "laughing": "😂", "haha": "😂",
	"smiley": "😊", "glimlach": "😊", "smile": "😊", "vuur": "🔥", "vuurtje": "🔥", "vlam": "🔥", "vlammetje": "🔥", "fire": "🔥",
	"feest": "🎉", "feestje": "🎉", "party": "🎉", "confetti": "🎉", "applaus": "👏", "klappen": "👏", "clap": "👏", "clapping": "👏",
	"verdrietig": "😢", "huilen": "😢", "huilend": "😢", "sad": "😢", "crying": "😢", "verbaasd": "😮", "wauw": "😮", "wow": "😮", "surprised": "😮",
	"bidden": "🙏", "dankjewel": "🙏", "handjes": "🙏", "thanks": "🙏", "pray": "🙏", "praying hands": "🙏",
	"spierballen": "💪", "muscle": "💪", "kus": "😘", "kusje": "😘", "kiss": "😘", "ok": "👌", "oke": "👌", "okay": "👌",
	"vinkje": "✅", "check": "✅", "check mark": "✅", "ogen": "👀", "oogjes": "👀", "eyes": "👀", "raket": "🚀", "rocket": "🚀",
}

// emojiOf finds the reaction someone means: "een duimpje", "rood hartje emoji" or the emoji itself.
func emojiOf(s string) (string, bool) {
	s = strings.TrimSpace(s)
	if s != "" && fold(s) == "" && len(s) <= 32 {
		return s, true
	}
	f := " " + fold(s) + " "
	for _, extra := range []string{" een ", " a ", " an ", " emoji ", " reactie ", " reaction ", " er ", " op ", " on ", " it ", " dit ", " bericht "} {
		f = strings.ReplaceAll(f, extra, " ")
	}
	e, ok := emojis[strings.TrimSpace(f)]
	return e, ok
}
