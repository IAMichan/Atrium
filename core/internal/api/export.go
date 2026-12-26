package api

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"

	"github.com/IAMichan/atrium/core/internal/model"
	"github.com/IAMichan/atrium/core/internal/store"
)

func mapLink(l *model.Location) string {
	return fmt.Sprintf("https://www.openstreetmap.org/?mlat=%f&mlon=%f#map=16/%f/%f", l.Lat, l.Lng, l.Lat, l.Lng)
}

// export streams a whole chat as readable text or as JSON.
func (s *Server) export(w http.ResponseWriter, r *http.Request) {
	chat, err := s.chat(r)
	if err != nil {
		s.respond(w, r, func(http.ResponseWriter, *http.Request) (any, error) { return nil, err })
		return
	}
	asText := r.URL.Query().Get("format") != "json"
	var write func(m *model.Message, first bool) error
	if asText {
		w.Header().Set("Content-Type", "text/plain; charset=utf-8")
		_, _ = fmt.Fprintf(w, "%s (%s)\n\n", oneLine(chat.Title), oneLine(chat.Network))
		write = func(m *model.Message, _ bool) error {
			_, err := io.WriteString(w, textLine(m))
			return err
		}
	} else {
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		head, _ := json.Marshal(chat)
		_, _ = fmt.Fprintf(w, `{"chat":%s,"messages":[`, head)
		write = func(m *model.Message, first bool) error {
			raw, err := json.Marshal(m)
			if err != nil {
				return err
			}
			if !first {
				raw = append([]byte(",\n"), raw...)
			}
			_, err = w.Write(raw)
			return err
		}
	}
	if err = eachMessage(r, s.Store, chat.ID, write); err != nil {
		s.Log.Warn().Err(err).Msg("Export stopped halfway")
		panic(http.ErrAbortHandler) // the client must not take half a file for a whole one
	}
	if !asText {
		_, _ = io.WriteString(w, "]}\n")
	}
}

func eachMessage(r *http.Request, st *store.Store, chatID string, fn func(m *model.Message, first bool) error) error {
	first := true
	return st.EachMessage(r.Context(), chatID, func(msgs []*model.Message) error {
		for _, m := range msgs {
			if err := fn(m, first); err != nil {
				return err
			}
			first = false
		}
		return nil
	})
}

func textLine(m *model.Message) string {
	var b strings.Builder
	fmt.Fprintf(&b, "[%s] ", time.UnixMilli(m.Timestamp).Format("2006-01-02 15:04"))
	if m.Kind != "system" {
		b.WriteString(oneLine(m.Sender.Name) + ": ")
	}
	switch {
	case m.Deleted:
		b.WriteString("(deleted)")
	case m.Poll != nil:
		b.WriteString("Poll: " + oneLine(m.Poll.Question))
		for _, o := range m.Poll.Options {
			fmt.Fprintf(&b, "\n    %s: %d", oneLine(o.Text), o.Votes)
		}
	case m.Location != nil:
		b.WriteString(indentLines(m.Text) + " " + mapLink(m.Location))
	default:
		for _, a := range m.Attachments {
			fmt.Fprintf(&b, "<%s: %s> ", oneLine(a.Kind), oneLine(a.Name))
		}
		b.WriteString(indentLines(m.Text))
	}
	return b.String() + "\n"
}

var lineBreaks = strings.NewReplacer("\r\n", "\\n", "\n", "\\n", "\r", "\\r", "\u0085", "\\n", "\u2028", "\\n", "\u2029", "\\n")

// oneLine makes a name safe to put in a line of the export: direction controls
// are dropped and a line break becomes a visible \n, so a name can never start
// a new, forged line.
func oneLine(s string) string {
	return lineBreaks.Replace(model.StripBidi(s))
}

// indentLines keeps a multi-line message inside its own entry: every line after
// the first is indented, so "[time] Name: text" can only appear at a line start
// when the exporter wrote it.
func indentLines(s string) string {
	return strings.Join(strings.Split(lineBreaks2.Replace(model.StripBidi(s)), "\n"), "\n    ")
}

var lineBreaks2 = strings.NewReplacer("\r\n", "\n", "\r", "\n", "\u0085", "\n", "\u2028", "\n", "\u2029", "\n")
