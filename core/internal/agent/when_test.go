package agent

import (
	"testing"
	"time"
)

func TestParseWhen(t *testing.T) {
	now := time.Date(2026, 12, 23, 10, 30, 0, 0, time.Local) // a Wednesday
	for text, want := range map[string]string{
		"tomorrow": "2026-12-24 08:00", "Tomorrow at 9": "2026-12-24 09:00", "today 17:15": "2026-12-23 17:15", "9:00": "2026-12-24 09:00", "11:00": "2026-12-23 11:00",
		"friday 14:30": "2026-12-25 14:30", "wed 9:00": "2026-12-30 09:00", "wednesday 12:00": "2026-12-23 12:00", "in 3 days": "2026-12-26 10:30", "+2h": "2026-12-23 12:30", "in 1 week": "2026-12-30 10:30",
		"2027-01-05": "2027-01-05 08:00", "2027-01-05 7:05": "2027-01-05 07:05", "2027-01-05T07:05": "2027-01-05 07:05",
	} {
		if got, err := parseWhen(text, now); err != nil || got.Format("2006-01-02 15:04") != want {
			t.Errorf("%q: %s %v, want %s", text, got.Format("2006-01-02 15:04"), err, want)
		}
	}
	if got, err := parseWhen("2027-01-05T07:05:00Z", now); err != nil || got.UTC().Hour() != 7 {
		t.Errorf("with a zone: %s %v", got, err)
	}
	for _, bad := range []string{"", "yesterday", "2020-01-01", "today 9:00", "tomorrow 25:00", "tomorrow 9:61", "soon", "9", "in days", "fr 9:00", "tomorrow 9:00 sharp"} {
		if got, err := parseWhen(bad, now); err == nil {
			t.Errorf("%q became %s", bad, got)
		}
	}
}
