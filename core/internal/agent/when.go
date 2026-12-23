package agent

import (
	"fmt"
	"regexp"
	"strconv"
	"strings"
	"time"
)

var (
	inTime   = regexp.MustCompile(`^(?:\+|in )\s*(\d{1,4})\s*(m|min|minutes?|h|hours?|d|days?|w|weeks?)$`)
	isoTime  = regexp.MustCompile(`^(\d{4}-\d\d-\d\d)t`)
	clock    = regexp.MustCompile(`^(\d{1,2})(?::(\d{2}))?$`)
	weekdays = []string{"sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"}
)

const whenHelp = `A time in the time zone of the user: "2026-12-24 09:00", "tomorrow 9:00", "friday 14:30", "17:00", or "in 3 days". Without an hour it is 8:00.`

// parseWhen reads a moment in the future as people write it.
func parseWhen(text string, now time.Time) (time.Time, error) {
	t, err := readWhen(strings.ToLower(strings.TrimSpace(text)), now)
	if err == nil && !t.After(now) {
		err = fmt.Errorf("%q is in the past", text)
	}
	return t, err
}

func readWhen(text string, now time.Time) (time.Time, error) {
	wrong := fmt.Errorf(`%q is no time; use for example "2026-12-24 09:00", "tomorrow 9:00", "friday 14:30" or "in 3 days"`, text)
	if t, err := time.Parse(time.RFC3339, strings.ToUpper(text)); err == nil {
		return t, nil
	}
	if m := inTime.FindStringSubmatch(text); m != nil {
		n, _ := strconv.Atoi(m[1])
		switch m[2][0] {
		case 'm':
			return now.Add(time.Duration(n) * time.Minute), nil
		case 'h':
			return now.Add(time.Duration(n) * time.Hour), nil
		case 'w':
			return now.AddDate(0, 0, 7*n), nil
		}
		return now.AddDate(0, 0, n), nil
	}
	words := strings.Fields(strings.ReplaceAll(isoTime.ReplaceAllString(text, "$1 "), " at ", " "))
	if len(words) == 0 || len(words) > 2 {
		return now, wrong
	}
	at := func(day time.Time, hour string) (time.Time, error) {
		h, min := 8, 0
		if hour != "" {
			m := clock.FindStringSubmatch(hour)
			if m == nil {
				return now, wrong
			}
			h, _ = strconv.Atoi(m[1])
			min, _ = strconv.Atoi(m[2])
			if h > 23 || min > 59 {
				return now, wrong
			}
		}
		return time.Date(day.Year(), day.Month(), day.Day(), h, min, 0, 0, now.Location()), nil
	}
	hour := ""
	if len(words) == 2 {
		hour = words[1]
	}
	switch day := words[0]; {
	case day == "today":
		return at(now, hour)
	case day == "tomorrow":
		return at(now.AddDate(0, 0, 1), hour)
	case len(words) == 1 && strings.Contains(day, ":"):
		t, err := at(now, day)
		if err == nil && !t.After(now) {
			t = t.AddDate(0, 0, 1)
		}
		return t, err
	default:
		if d, err := time.ParseInLocation("2006-01-02", day, now.Location()); err == nil {
			return at(d, hour)
		}
		for i, name := range weekdays {
			if len(day) >= 3 && strings.HasPrefix(name, day) {
				t, err := at(now.AddDate(0, 0, (i-int(now.Weekday())+7)%7), hour)
				if err == nil && !t.After(now) {
					t = t.AddDate(0, 0, 7)
				}
				return t, err
			}
		}
	}
	return now, wrong
}
