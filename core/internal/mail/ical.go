package mail

import (
	"bytes"
	"io"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"
	_ "time/tzdata" // Windows has no list of time zones that Go can read
	"unicode"
	"unicode/utf8"

	"github.com/emersion/go-message/charset"
)

// A small reader for iCalendar (RFC 5545), only for what an invitation needs. The file is from a
// stranger: it has hard limits, it never fails on odd lines and it asks nothing from the network.
const (
	icalMax   = 512 << 10
	icalLines = 20_000
	icalParts = 500
	icalDepth = 6
)

type icalProp struct {
	name   string // in capitals
	params map[string]string
	value  string // still escaped, on one line
}

type icalPart struct {
	name  string
	props []icalProp
	parts []*icalPart
}

func (p *icalPart) get(name string) *icalProp {
	for i := range p.props {
		if p.props[i].name == name {
			return &p.props[i]
		}
	}
	return nil
}

// word is a value in capitals, such as that of METHOD.
func (p *icalPart) word(name string) string {
	if v := p.get(name); v != nil {
		return strings.ToUpper(strings.TrimSpace(v.value))
	}
	return ""
}

// text is a value for people: without escapes, on one line and without signs that change its order.
func (p *icalPart) text(name string, max int) string {
	if v := p.get(name); v != nil {
		return shownText(unescapeText(v.value), max)
	}
	return ""
}

func shownText(s string, max int) string {
	s = strings.Map(func(r rune) rune {
		if unicode.IsControl(r) || r == '\u2028' || r == '\u2029' {
			return ' '
		}
		if unicode.Is(unicode.Cf, r) && r != '\u200d' { // emoji are joined with that one
			return -1
		}
		return r
	}, s)
	return clip(strings.Join(strings.Fields(s), " "), max)
}

func unescapeText(s string) string {
	if !strings.Contains(s, `\`) {
		return s
	}
	var b strings.Builder
	for i := 0; i < len(s); i++ {
		if s[i] != '\\' || i+1 == len(s) {
			b.WriteByte(s[i])
			continue
		}
		switch n := s[i+1]; n {
		case 'n', 'N':
			b.WriteByte('\n')
		case '\\', ',', ';', ':', '"':
			b.WriteByte(n)
		default:
			b.WriteByte('\\') // a path that nobody escaped
			continue
		}
		i++
	}
	return b.String()
}

// readICal gives the VCALENDAR of a file, or nil.
func readICal(raw []byte) *icalPart {
	if len(raw) > icalMax {
		return nil
	}
	raw = bytes.TrimPrefix(raw, []byte("\xef\xbb\xbf"))
	raw = bytes.ReplaceAll(bytes.ReplaceAll(raw, []byte("\r\n"), []byte("\n")), []byte("\r"), []byte("\n"))
	// Long lines go on after a space. That can cut a letter in half, so this comes before the letters.
	raw = bytes.ReplaceAll(bytes.ReplaceAll(raw, []byte("\n "), nil), []byte("\n\t"), nil)
	if !utf8.Valid(raw) {
		if r, err := charset.Reader("windows-1252", bytes.NewReader(raw)); err == nil {
			if b, err := io.ReadAll(r); err == nil {
				raw = b
			}
		}
	}
	root := &icalPart{}
	open := []*icalPart{root}
	lines, parts := 0, 0
	for line := range strings.SplitSeq(strings.ToValidUTF8(string(raw), "�"), "\n") {
		if lines++; lines > icalLines {
			return nil
		}
		p, ok := icalLine(line)
		if !ok {
			continue
		}
		top := open[len(open)-1]
		switch p.name {
		case "BEGIN":
			if parts++; parts > icalParts || len(open) > icalDepth {
				return nil
			}
			child := &icalPart{name: strings.ToUpper(strings.TrimSpace(p.value))}
			top.parts = append(top.parts, child)
			open = append(open, child)
		case "END":
			if name := strings.ToUpper(strings.TrimSpace(p.value)); len(open) > 1 && top.name == name {
				open = open[:len(open)-1]
			}
		default:
			top.props = append(top.props, p)
		}
	}
	for _, c := range root.parts {
		if c.name == "VCALENDAR" {
			return c
		}
	}
	return nil
}

var icalName = regexp.MustCompile(`^[A-Za-z0-9-]{1,60}$`)

// icalLine reads NAME;PARAM=value;PARAM="value":value.
func icalLine(line string) (icalProp, bool) {
	line = strings.Map(func(r rune) rune {
		if unicode.IsControl(r) && r != '\t' {
			return -1
		}
		return r
	}, line)
	colon := outside(line, ':')
	if colon < 0 {
		colon = strings.IndexByte(line, ':') // a quote that nobody closed
	}
	if colon < 0 {
		return icalProp{}, false
	}
	head := line[:colon]
	p := icalProp{value: line[colon+1:]}
	for first := true; head != ""; first = false {
		part := head
		if i := outside(head, ';'); i >= 0 {
			part, head = head[:i], head[i+1:]
		} else {
			head = ""
		}
		if first {
			p.name = strings.ToUpper(strings.TrimSpace(part))
			continue
		}
		k, v, _ := strings.Cut(part, "=")
		if k = strings.ToUpper(strings.TrimSpace(k)); k == "" || len(p.params) >= 40 {
			continue
		}
		if p.params == nil {
			p.params = map[string]string{}
		}
		p.params[k] = caret.Replace(strings.Trim(strings.TrimSpace(v), `"`))
	}
	return p, icalName.MatchString(p.name)
}

// caret undoes RFC 6868.
var caret = strings.NewReplacer("^n", " ", "^'", `"`, "^^", "^")

// outside finds a sign that is not between quotes.
func outside(s string, c byte) int {
	quoted := false
	for i := 0; i < len(s); i++ {
		if s[i] == '"' {
			quoted = !quoted
		} else if s[i] == c && !quoted {
			return i
		}
	}
	return -1
}

// --- time -------------------------------------------------------------------

// icalTime is a moment, or a day.
type icalTime struct {
	time.Time
	day      bool
	floating bool   // the time on the clock wherever you are
	unknown  string // a time zone that nobody knows; the time is then read as floating
}

var icalMoment = regexp.MustCompile(`^(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d)(\d\d)?(Z)?)?$`)

// wall reads the numbers of a time, without a zone.
func wall(v string) (t time.Time, day, utc, ok bool) {
	v = strings.NewReplacer("-", "", ":", "").Replace(strings.ToUpper(strings.TrimSpace(v)))
	m := icalMoment.FindStringSubmatch(v)
	if m == nil {
		return t, false, false, false
	}
	n := func(i int) int { x, _ := strconv.Atoi(m[i]); return x }
	t = time.Date(n(1), time.Month(n(2)), n(3), n(4), n(5), min(n(6), 59), 0, time.UTC)
	if t.Day() != n(3) || int(t.Month()) != n(2) || t.Hour() != n(4) || t.Minute() != n(5) {
		return t, false, false, false
	}
	return t, m[4] == "", m[7] != "", true
}

// moment gives the time in a property. Nil is none, or one that makes no sense.
func (cal *icalPart) moment(p *icalProp) *icalTime {
	if p == nil {
		return nil
	}
	t, day, utc, ok := wall(p.value)
	if !ok || t.Year() < 1900 || t.Year() > 2200 {
		return nil
	}
	if day || p.params["VALUE"] == "DATE" {
		return &icalTime{Time: time.Date(t.Year(), t.Month(), t.Day(), 0, 0, 0, 0, time.UTC), day: true}
	}
	if utc {
		return &icalTime{Time: t}
	}
	here := time.Date(t.Year(), t.Month(), t.Day(), t.Hour(), t.Minute(), t.Second(), 0, time.Local)
	zone := p.params["TZID"]
	if zone == "" {
		return &icalTime{Time: here, floating: true}
	}
	if at, ok := cal.inZone(zone, t); ok {
		return &icalTime{Time: at}
	}
	return &icalTime{Time: here, floating: true, unknown: shownText(zone, 80)}
}

var (
	zonePath = regexp.MustCompile(`[A-Za-z_]+(?:/[A-Za-z0-9_+-]+){1,2}$`)
	zoneWord = regexp.MustCompile(`^[A-Za-z0-9_+-]{2,40}$`)
)

// inZone puts a time in a zone. A name that everybody knows goes first, then what the file itself
// says about the zone, then the names of Windows.
func (cal *icalPart) inZone(name string, t time.Time) (time.Time, bool) {
	in := func(loc *time.Location) time.Time {
		return time.Date(t.Year(), t.Month(), t.Day(), t.Hour(), t.Minute(), t.Second(), 0, loc)
	}
	// "/freeassociation.sourceforge.net/Europe/Amsterdam" is also just Europe/Amsterdam.
	if path := zonePath.FindString(name); path != "" {
		for path != "" {
			if loc, err := time.LoadLocation(path); err == nil {
				return in(loc), true
			}
			_, rest, more := strings.Cut(path, "/")
			if !more || !strings.Contains(rest, "/") {
				break
			}
			path = rest
		}
	}
	for _, z := range cal.parts {
		if id := z.get("TZID"); z.name == "VTIMEZONE" && id != nil && strings.Trim(id.value, `" `) == strings.TrimSpace(name) {
			if offset, ok := z.offset(t); ok {
				return t.Add(-offset), true
			}
		}
	}
	if known := windowsZones[strings.ToLower(strings.TrimSpace(name))]; known != "" {
		if loc, err := time.LoadLocation(known); err == nil {
			return in(loc), true
		}
	}
	if zoneWord.MatchString(name) && !strings.EqualFold(name, "local") {
		if loc, err := time.LoadLocation(name); err == nil {
			return in(loc), true
		}
	}
	return time.Time{}, false
}

// offset works out the difference with UTC from the rules of a VTIMEZONE, for a time on the clock.
func (p *icalPart) offset(at time.Time) (time.Duration, bool) {
	var last time.Time
	var found, any bool
	var out, standard time.Duration
	for _, part := range p.parts {
		if part.name != "STANDARD" && part.name != "DAYLIGHT" {
			continue
		}
		to := part.get("TZOFFSETTO")
		if to == nil {
			continue
		}
		offset, ok := readOffset(to.value)
		if !ok {
			continue
		}
		if !any || part.name == "STANDARD" {
			standard = offset
		}
		any = true
		try := func(t time.Time) {
			if !t.After(at) && (!found || t.After(last)) {
				last, found, out = t, true, offset
			}
		}
		start := part.get("DTSTART")
		if start == nil {
			continue
		}
		from, _, _, ok := wall(start.value)
		if !ok {
			continue
		}
		try(from)
		if rule := part.get("RRULE"); rule != nil {
			r := readRule(rule.value)
			until, _, _, ends := wall(r["UNTIL"])
			for year := at.Year() - 1; year <= at.Year(); year++ {
				if t, ok := yearly(r, from, year); ok && !t.Before(from) && (!ends || !t.After(until.Add(24*time.Hour))) {
					try(t)
				}
			}
		}
		for _, more := range part.props {
			if more.name != "RDATE" {
				continue
			}
			for v := range strings.SplitSeq(more.value, ",") {
				if t, _, _, ok := wall(v); ok {
					try(t)
				}
			}
		}
	}
	if !found {
		return standard, any
	}
	return out, true
}

func readOffset(v string) (time.Duration, bool) {
	v = strings.ReplaceAll(strings.TrimSpace(v), ":", "")
	if len(v) != 5 && len(v) != 7 || v[0] != '+' && v[0] != '-' {
		return 0, false
	}
	n, err := strconv.Atoi(v[1:5])
	if err != nil || n < 0 || n > 1500 || n%100 > 59 {
		return 0, false
	}
	d := time.Duration(n/100)*time.Hour + time.Duration(n%100)*time.Minute
	if v[0] == '-' {
		d = -d
	}
	return d, true
}

// readRule splits FREQ=WEEKLY;BYDAY=MO,WE.
func readRule(v string) map[string]string {
	out := map[string]string{}
	for part := range strings.SplitSeq(strings.ToUpper(v), ";") {
		if k, v, ok := strings.Cut(part, "="); ok && len(out) < 30 {
			out[strings.TrimSpace(k)] = strings.TrimSpace(v)
		}
	}
	return out
}

var (
	weekdays = []string{"SU", "MO", "TU", "WE", "TH", "FR", "SA"}
	ruleDay  = regexp.MustCompile(`^([+-]?\d{1,2})?(SU|MO|TU|WE|TH|FR|SA)$`)
)

// yearly is the moment in a year when a zone changes its clock.
func yearly(r map[string]string, from time.Time, year int) (time.Time, bool) {
	if r["FREQ"] != "YEARLY" {
		return time.Time{}, false
	}
	month := from.Month()
	if n, err := strconv.Atoi(r["BYMONTH"]); err == nil && n >= 1 && n <= 12 {
		month = time.Month(n)
	}
	on := func(day int) time.Time {
		return time.Date(year, month, day, from.Hour(), from.Minute(), from.Second(), 0, time.UTC)
	}
	m := ruleDay.FindStringSubmatch(r["BYDAY"])
	if m == nil {
		return on(from.Day()), true
	}
	weekday := time.Weekday(slices.Index(weekdays, m[2]))
	if m[1] == "" {
		// "The Sunday from the 8th to the 14th", as older programs write it.
		for v := range strings.SplitSeq(r["BYMONTHDAY"], ",") {
			if n, err := strconv.Atoi(v); err == nil && n >= 1 && n <= 31 && on(n).Weekday() == weekday && on(n).Month() == month {
				return on(n), true
			}
		}
		return time.Time{}, false
	}
	nth, _ := strconv.Atoi(m[1])
	if nth > 0 {
		first := on(1)
		return first.AddDate(0, 0, (int(weekday-first.Weekday())+7)%7+7*(nth-1)), true
	}
	last := on(1).AddDate(0, 1, -1)
	return last.AddDate(0, 0, -(int(last.Weekday()-weekday)+7)%7+7*(nth+1)), true
}

var icalSpan = regexp.MustCompile(`^\+?P(?:(\d{1,4})W)?(?:(\d{1,5})D)?(?:T(?:(\d{1,6})H)?(?:(\d{1,7})M)?(?:(\d{1,8})S)?)?$`)

// span reads a DURATION such as PT1H30M, as days and the rest.
func span(v string) (days int, rest time.Duration, ok bool) {
	m := icalSpan.FindStringSubmatch(strings.ToUpper(strings.TrimSpace(v)))
	if m == nil {
		return 0, 0, false
	}
	n := func(i int) int { x, _ := strconv.Atoi(m[i]); return x }
	return n(1)*7 + n(2), time.Duration(n(3))*time.Hour + time.Duration(n(4))*time.Minute + time.Duration(n(5))*time.Second, true
}

// windowsZones are the names that Outlook uses, for a file that does not explain them.
var windowsZones = map[string]string{
	"utc": "Etc/UTC", "gmt standard time": "Europe/London", "greenwich standard time": "Atlantic/Reykjavik", "w. europe standard time": "Europe/Berlin",
	"romance standard time": "Europe/Paris", "central europe standard time": "Europe/Budapest", "central european standard time": "Europe/Warsaw",
	"e. europe standard time": "Europe/Chisinau", "fle standard time": "Europe/Kiev", "gtb standard time": "Europe/Bucharest", "turkey standard time": "Europe/Istanbul",
	"russian standard time": "Europe/Moscow", "israel standard time": "Asia/Jerusalem", "egypt standard time": "Africa/Cairo", "south africa standard time": "Africa/Johannesburg",
	"morocco standard time": "Africa/Casablanca", "w. central africa standard time": "Africa/Lagos", "e. africa standard time": "Africa/Nairobi",
	"arab standard time": "Asia/Riyadh", "arabian standard time": "Asia/Dubai", "iran standard time": "Asia/Tehran", "pakistan standard time": "Asia/Karachi",
	"india standard time": "Asia/Kolkata", "sri lanka standard time": "Asia/Colombo", "nepal standard time": "Asia/Kathmandu", "bangladesh standard time": "Asia/Dhaka",
	"se asia standard time": "Asia/Bangkok", "china standard time": "Asia/Shanghai", "singapore standard time": "Asia/Singapore", "taipei standard time": "Asia/Taipei",
	"tokyo standard time": "Asia/Tokyo", "korea standard time": "Asia/Seoul", "w. australia standard time": "Australia/Perth", "cen. australia standard time": "Australia/Adelaide",
	"aus central standard time": "Australia/Darwin", "e. australia standard time": "Australia/Brisbane", "aus eastern standard time": "Australia/Sydney", "tasmania standard time": "Australia/Hobart",
	"new zealand standard time": "Pacific/Auckland", "azores standard time": "Atlantic/Azores", "e. south america standard time": "America/Sao_Paulo", "argentina standard time": "America/Buenos_Aires",
	"sa eastern standard time": "America/Cayenne", "newfoundland standard time": "America/St_Johns", "atlantic standard time": "America/Halifax", "sa western standard time": "America/La_Paz",
	"pacific sa standard time": "America/Santiago", "sa pacific standard time": "America/Bogota", "eastern standard time": "America/New_York", "us eastern standard time": "America/Indianapolis",
	"central standard time": "America/Chicago", "canada central standard time": "America/Regina", "central america standard time": "America/Guatemala",
	"central standard time (mexico)": "America/Mexico_City", "mountain standard time": "America/Denver", "us mountain standard time": "America/Phoenix",
	"pacific standard time": "America/Los_Angeles", "alaskan standard time": "America/Anchorage", "hawaiian standard time": "Pacific/Honolulu",
}
