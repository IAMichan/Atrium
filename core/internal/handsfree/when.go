package handsfree

import (
	"fmt"
	"regexp"
	"strings"
	"time"
)

const num = `(\d+|[a-z]+)`

var (
	inTime  = regexp.MustCompile(`^(?:over|in|na|after|voor|for)?\s*(?:een |an? )?(?:(half uur|halfuur|half hour|kwartier|quarter(?: of an hour)?)|` + num + `\s+(minuut|minuten|minutes?|uur|uurtje|uren|hours?|dag|dagen|days?|week|weken|weeks?)|(uur|uurtje|hour|week|dag|day))$`)
	clock   = regexp.MustCompile(`(?:^|\s)(?:(?:om|at|tot|until)\s+)?(?:(half|kwart over|kwart voor|quarter past|quarter to|half past)\s+)?` + num + `(?:[ :.](\d{2}))?(?:\s*(?:uur|oclock|o clock|h))?(?:\s*(am|pm))?$`)
	dayWord = regexp.MustCompile(`^(?:op |on |tot |until |voor |for )?(vandaag|today|vanochtend|vanmiddag|vanavond|vannacht|tonight|morgen|tomorrow|overmorgen|(?:maan|dins|woens|donder|vrij|zater|zon)dag|(?:mon|tues|wednes|thurs|fri|satur|sun)day)\s*(ochtend|morgen|middag|avond|morning|afternoon|evening|night)?`)
)

var weekdays = map[string]time.Weekday{
	"zondag": 0, "maandag": 1, "dinsdag": 2, "woensdag": 3, "donderdag": 4, "vrijdag": 5, "zaterdag": 6,
	"sunday": 0, "monday": 1, "tuesday": 2, "wednesday": 3, "thursday": 4, "friday": 5, "saturday": 6,
}

var parts = map[string]int{
	"ochtend": 9, "morgen": 9, "morning": 9, "middag": 14, "afternoon": 14, "avond": 19, "evening": 19, "night": 21,
	"vanochtend": 9, "vanmiddag": 14, "vanavond": 19, "tonight": 19, "vannacht": 23,
}

func looksLikeTime(s string) bool {
	_, ok := ParseWhen(s, time.Now())
	return ok
}

// ParseWhen reads a moment as people say it: "over een half uur", "morgen om half negen", "tonight".
func ParseWhen(s string, now time.Time) (time.Time, bool) {
	// The digits of a clock stay apart from each other.
	s = strings.TrimSpace(strings.ReplaceAll(fold(strings.ReplaceAll(s, ":", " ")), "  ", " "))
	if s == "" {
		return now, false
	}
	if s == "later" || s == "straks" || s == "later vandaag" || s == "later today" {
		return now.Add(3 * time.Hour).Truncate(time.Minute), true
	}
	if m := inTime.FindStringSubmatch(s); m != nil {
		n, unit := 1, m[3]
		switch {
		case strings.HasPrefix(m[1], "half"):
			return now.Add(30 * time.Minute), true
		case m[1] != "":
			return now.Add(15 * time.Minute), true
		case m[4] != "":
			unit = m[4]
		default:
			var ok bool
			if n, ok = number(m[2]); !ok || n == 0 {
				return now, false
			}
			// "voor acht uur" is a clock, "voor een uur" is not; "om" never gets here.
			if strings.HasPrefix(s, "voor ") && unit == "uur" && n > 3 {
				break
			}
		}
		switch {
		case strings.HasPrefix(unit, "min"):
			return now.Add(time.Duration(n) * time.Minute), true
		case strings.HasPrefix(unit, "uur") || strings.HasPrefix(unit, "uren") || strings.HasPrefix(unit, "hour"):
			return now.Add(time.Duration(n) * time.Hour), true
		case strings.HasPrefix(unit, "da"):
			return now.AddDate(0, 0, n), true
		default:
			return now.AddDate(0, 0, 7*n), true
		}
	}

	day := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, now.Location())
	today := day
	hour, minute, part, named, am := -1, 0, 0, false, false
	if m := dayWord.FindStringSubmatch(s); m != nil {
		named = true
		switch d := m[1]; d {
		case "morgen", "tomorrow":
			day, hour = day.AddDate(0, 0, 1), 9
		case "overmorgen":
			day, hour = day.AddDate(0, 0, 2), 9
		default:
			if wd, ok := weekdays[d]; ok {
				ahead := (int(wd) - int(now.Weekday()) + 7) % 7
				if ahead == 0 {
					ahead = 7
				}
				day, hour = day.AddDate(0, 0, ahead), 9
			}
		}
		for _, p := range []string{m[1], m[2]} {
			if h, ok := parts[p]; ok && !(p == "morgen" && p == m[1]) {
				hour, part = h, h
			}
		}
		s = strings.TrimSpace(s[len(m[0]):])
	}
	if s != "" {
		m := clock.FindStringSubmatch(" " + s)
		if m == nil || strings.TrimSpace(m[0]) != s {
			return now, false
		}
		h, ok := number(m[2])
		if !ok || h > 24 {
			return now, false
		}
		// A number on its own is only a time with something that says so.
		if !named && m[1] == "" && !regexp.MustCompile(`^(?:om|at|tot|until) |uur|clock|am$|pm$|\d \d\d`).MatchString(s) {
			return now, false
		}
		hour, minute = h, 0
		if m[3] != "" {
			_, _ = fmt.Sscan(m[3], &minute)
		}
		switch m[1] {
		case "half": // half acht is 7:30
			hour, minute = hour-1, 30
		case "half past":
			minute = 30
		case "kwart over", "quarter past":
			minute = 15
		case "kwart voor", "quarter to":
			hour, minute = hour-1, 45
		}
		if hour < 0 {
			hour += 12
		}
		if minute > 59 {
			return now, false
		}
		am = m[4] == "am"
		switch pm := m[4] == "pm"; {
		case part >= 19 && hour%12 == 0 && !pm: // twelve in the evening is the end of that day
			hour = 24
		case part >= 21 && hour < 6 && !pm: // two at night is after midnight, which can be now
			if at := time.Date(day.Year(), day.Month(), day.Day(), hour, minute, 0, 0, now.Location()); !day.Equal(today) || !at.After(now) {
				day = day.AddDate(0, 0, 1)
			}
		case hour == 12 && am:
			hour = 0
		case hour < 12 && (pm || part >= 14):
			hour += 12
		}
	}
	if hour < 0 {
		return now, false
	}
	at := time.Date(day.Year(), day.Month(), day.Day(), hour, minute, 0, 0, now.Location())
	if !at.After(now) {
		// "om vijf uur" in the afternoon is not five in the morning.
		if hour < 12 && at.Add(12*time.Hour).After(now) && !named && !am {
			return at.Add(12 * time.Hour), true
		}
		if named {
			return now, false
		}
		at = at.AddDate(0, 0, 1)
	}
	return at, true
}

// speakTime says when something is, seen from now.
func (l Lang) speakTime(t, now time.Time) string {
	clock := t.Format("15:04")
	switch days := int(startOfDay(t).Sub(startOfDay(now)).Hours()+12) / 24; {
	case days == 0:
		return l.say("om "+clock, "at "+clock)
	case days == 1:
		return l.say("morgen om "+clock, "tomorrow at "+clock)
	case days < 7:
		names := [...]string{"zondag", "maandag", "dinsdag", "woensdag", "donderdag", "vrijdag", "zaterdag"}
		return l.say(names[t.Weekday()]+" om "+clock, t.Weekday().String()+" at "+clock)
	}
	return l.say(t.Format("2-1")+" om "+clock, t.Format("January 2")+" at "+clock)
}

func startOfDay(t time.Time) time.Time {
	return time.Date(t.Year(), t.Month(), t.Day(), 0, 0, 0, 0, t.Location())
}
