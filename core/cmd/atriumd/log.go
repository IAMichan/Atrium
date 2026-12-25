package main

import (
	"encoding/json"
	"io"
	"regexp"
	"strings"
	"time"

	"github.com/rs/zerolog"
)

// newLog makes the log of the program. The libraries of the networks write to it too, and some of
// what they say has phone numbers, names or the address of a request with its token in it.
func newLog(out io.Writer, level zerolog.Level) zerolog.Logger {
	return zerolog.New(zerolog.ConsoleWriter{Out: out, TimeFormat: time.TimeOnly, NoColor: true, FormatPrepare: cleanLog}).
		Level(level).With().Timestamp().Logger()
}

const hidden = "…"

var (
	logURL     = regexp.MustCompile(`\b([a-zA-Z][a-zA-Z0-9+.-]*)://(?:[^\s/@"'<>]*@)?([^\s/?#"'<>]+)[/?#][^\s"'<>]*`)
	logAddress = regexp.MustCompile(`[\w.+:%-]+@([\w-]+(?:\.[\w-]+)*)`)
	// A phone number is written with or without spaces; a token is one long word.
	logNumber = regexp.MustCompile(`\+\d[\d ().-]{6,}\d|\d{7,}`)
	logToken  = regexp.MustCompile(`[\w+=-]{40,}`)
	// Fields that are a name, a number, a secret or something that somebody wrote.
	logPrivate = regexp.MustCompile(`(?i)^(name|title|topic|text|body|caption|content|payload|data|query|url|raw)$|` +
		`_(name|title|topic|text|body|content|payload|data|url)$|^raw_|phone|number|e164|username|email|token|cookie|secret|password`)
)

// cleanLog takes out of a line what must not be in a log, before it is written.
func cleanLog(line map[string]any) error {
	for key, value := range line {
		switch key {
		case zerolog.TimestampFieldName, zerolog.LevelFieldName:
			continue
		}
		switch v := value.(type) {
		case string:
			if v != "" && logPrivate.MatchString(key) {
				line[key] = hidden
			} else {
				line[key] = cleanText(v)
			}
		case json.Number:
			if len(strings.TrimLeft(v.String(), "-")) >= 7 || logPrivate.MatchString(key) {
				line[key] = hidden
			}
		case map[string]any, []any: // a whole message of a network
			line[key] = hidden
		}
	}
	return nil
}

func cleanText(s string) string {
	s = logURL.ReplaceAllString(s, "$1://$2/"+hidden)
	s = logAddress.ReplaceAllString(s, hidden+"@$1")
	s = logNumber.ReplaceAllString(s, hidden)
	return logToken.ReplaceAllString(s, hidden)
}
