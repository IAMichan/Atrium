package handsfree

import (
	"context"
	"fmt"
	"regexp"
	"slices"
	"strconv"
	"strings"
)

// Question is something an agent wants to know before it goes on.
type Question struct {
	Text    string   `json:"text"`
	Options []Option `json:"options,omitempty"`
	// Many is true when more than one option may be chosen.
	Many bool `json:"many,omitempty"`
	// Strict is true when only an option is an answer.
	Strict bool `json:"strict,omitempty"`
}

// Option is an answer that the agent proposes.
type Option struct {
	Label string `json:"label"`
	About string `json:"about,omitempty"`
}

var (
	advised = re(`(.+?)\s*[(\[]\s*(?:recommended|aanbevolen|aangeraden)\s*[)\]]`)
	// wrapped is a choice with the words around it: "doe maar de tweede optie graag".
	wrapped   = re(`(?:(?:ik|i)\s+)?(?:(?:kies|wil|neem|doe|ga|choose|want|pick|take|do|go)\s+)?(?:(?:maar|dan|graag|voor|for|with)\s+)*(?:(?:de|het|the)\s+)?(?P<text>.+?)(?:\s+(?:maar|graag|dan|please|alsjeblieft))*`)
	byNumber  = re(`(?:optie|keuze|nummer|antwoord|option|choice|number)\s+(?P<text>\S+)|(?P<nth>\S+)\s+(?:optie|keuze|option|choice|one)`)
	theAdvice = re(`(?:(?:de|het|wat|the|what)\s+)?(?:aanbevolen|aangeraden|recommended|(?:jij|jouw|je|you|your)\s+(?:aanraadt?|adviseert|advies|recommend|advice))(?:\s+(?:optie|keuze|option|one))?`)
	everyOne  = re(`(?:allebei|(?:alle)?beide|allemaal|alles|alle (?:twee|drie|vier)|both|all(?: of them)?|everything)`)
	between   = re(`(.+?)(?:\s*,\s*|\s+(?:en|and|plus)\s+)(.+)`)
	places    = map[string]int{"eerste": 1, "first": 1, "tweede": 2, "second": 2, "derde": 3, "third": 3, "vierde": 4, "fourth": 4, "vijfde": 5, "fifth": 5,
		"laatste": -1, "last": -1, "b": 2, "c": 3, "d": 4}
	denies = []string{"niet", "geen", "nooit", "not", "no", "dont", "never", "zonder", "without", "nee"}
	filler = []string{"de", "het", "een", "en", "of", "in", "op", "the", "a", "an", "and", "or", "of", "to", "dat", "die", "dit", "that", "it"}
)

// plainLabel is an option without the note that the agent likes it best.
func (o Option) plainLabel() (string, bool) {
	if m := advised.FindStringSubmatch(o.Label); m != nil {
		return m[1], true
	}
	return o.Label, false
}

// advice is the note in an option that is not read back.
var advice = regexp.MustCompile(`(?i)\s*[(\[](?:recommended|aanbevolen|aangeraden)[)\]]`)

// pick finds which options were meant. More than one without Many means that it was not clear.
func (q Question) pick(said string) []Option {
	said = tidy(said)
	if found := q.one(said); len(found) > 0 || !q.Many {
		return found
	}
	if everyOne.MatchString(fold(said)) {
		return q.Options
	}
	var all []Option
	for rest := said; rest != ""; {
		part := rest
		if m := between.FindStringSubmatch(rest); m != nil {
			part, rest = m[1], m[2]
		} else {
			rest = ""
		}
		found := q.one(part)
		if len(found) != 1 {
			return nil // something else was said as well: that is an answer in own words
		}
		if !slices.Contains(all, found[0]) {
			all = append(all, found[0])
		}
	}
	return all
}

func (q Question) one(said string) []Option {
	where := func(fits func(label string, best bool) bool) (out []Option) {
		for _, o := range q.Options {
			if label, best := o.plainLabel(); fits(fold(label), best) {
				out = append(out, o)
			}
		}
		return out
	}
	whole := fold(said)
	if whole == "" {
		return nil
	}
	if same := where(func(label string, _ bool) bool { return label == whole }); len(same) == 1 {
		return same
	}
	if theAdvice.MatchString(whole) {
		return where(func(_ string, best bool) bool { return best })
	}
	core := whole
	if m := wrapped.FindStringSubmatch(whole); m != nil {
		core = m[1]
	}
	if same := where(func(label string, _ bool) bool { return label == core }); len(same) == 1 {
		return same
	}
	nth := func(word string) []Option {
		n, ok := places[word]
		if !ok {
			n, ok = number(word)
		}
		if n == -1 {
			n = len(q.Options)
		}
		if !ok || n < 1 || n > len(q.Options) {
			return nil
		}
		return q.Options[n-1 : n]
	}
	if m := byNumber.FindStringSubmatch(core); m != nil {
		if found := nth(m[1] + m[2]); found != nil {
			return found
		}
	}
	if !strings.Contains(core, " ") {
		// "twee" is the option "2 weken" before it is the second one.
		if n, ok := number(core); ok {
			if found := where(func(label string, _ bool) bool { return slices.Contains(strings.Fields(label), strconv.Itoa(n)) }); len(found) > 0 {
				return found
			}
		}
		if found := nth(core); found != nil {
			return found
		}
	}
	// A few words of the option are enough, but nothing may be said that is not in it.
	words := slices.DeleteFunc(strings.Fields(core), func(w string) bool { return slices.Contains(filler, w) })
	return where(func(label string, _ bool) bool {
		if len(words) == 0 {
			return false
		}
		// Dictation splits words: "donker rood".
		if alike(strings.Join(words, ""), strings.ReplaceAll(label, " ", "")) >= 0.9 {
			return true
		}
		has := strings.Fields(label)
		for _, no := range denies {
			// "mergen" is not a yes to "niet mergen".
			if slices.Contains(has, no) != slices.Contains(words, no) {
				return false
			}
		}
		for _, w := range words {
			if !slices.ContainsFunc(has, func(h string) bool {
				n, ok := number(w)
				return alike(w, h) >= 0.8 || ok && h == strconv.Itoa(n)
			}) {
				return false
			}
		}
		return true
	})
}

// speak says a question with its options; more explains them.
func (l Lang) speak(q Question) (say, more string) {
	say, more = cut(l.aloud(q.Text), shortText)
	for i, o := range q.Options {
		label, best := o.plainLabel()
		say += fmt.Sprintf(l.say(" Keuze %d: ", " Option %d: "), i+1) + strings.TrimRight(l.aloud(label), ".")
		if best {
			say += l.say(", aanbevolen", ", recommended")
		}
		say += "."
		if o.About != "" {
			more += " " + strings.TrimRight(l.aloud(label), ".") + ": " + l.aloud(o.About)
		}
	}
	if q.Many {
		say += l.say(" Je mag er meer kiezen.", " You can choose more than one.")
	}
	return strings.TrimSpace(say), strings.TrimSpace(more)
}

// asksBack says whether the agent waits for words of the person: in a question, or in how its answer ends.
func (l Lang) asksBack(j Job) bool {
	switch j.State {
	case JobWaiting:
		return !j.Permission && len(j.Questions) < 2
	case JobDone:
		return strings.HasSuffix(l.aloud(j.Short), "?")
	}
	return false
}

// asks is what a client waits for after a job was told.
func (l Lang) asks(j Job) string {
	if l.asksBack(j) {
		return "text"
	}
	return ""
}

// open makes what is said next the answer to the question of an agent, unless it is a command.
func (ss *session) open(s *Service, j Job, ask string) {
	if s.lang().asksBack(j) {
		ss.pending = &pending{until: s.now().Add(pendingFor), ask: ask, job: j.ID}
	}
}

// answered takes what was said after a question of an agent.
func (b brain) answered(ctx context.Context, p *pending, text string) string {
	j, ok := b.s.job(p.job)
	if !ok || !b.l.asksBack(j) {
		return b.answer(ctx, text) // answered on another device meanwhile
	}
	in := Parse(text)
	if len(j.Questions) == 1 && len(j.Questions[0].pick(text)) > 0 {
		return b.agentTo(ctx, text)
	}
	stays := b.l.say("Oké. Zeg later: antwoord T3 Code, met je antwoord.", "Okay. Later you can say: answer T3 Code, with your answer.")
	switch {
	case in.Kind == Stop:
		b.ss.ended, b.ss.queue = true, nil
		return stays
	case enough.MatchString(fold(tidy(text))):
		return stays
	case in.Kind == Repeat && fold(tidy(text)) != "sorry":
		b.ss.open(b.s, j, p.ask)
		return p.ask
	case in.Kind == More:
		say := b.more()
		b.ss.open(b.s, j, p.ask)
		return say
	case in.Kind == AgentTo:
		return b.agentTo(ctx, in.Text)
	case in.Kind == Reply:
		return b.agentTo(ctx, b.reads(ctx, in.Text, in.Clause))
	case slices.Contains([]Kind{News, Next, Read, Help, Agents, Result, Forward, Send, Agent, Remind}, in.Kind):
		return b.do(ctx, in)
	}
	// Anything else is an answer, also what is a command at another moment: "verwijder het maar".
	return b.agentTo(ctx, text)
}

// settleOn turns what was said into the answer to a question with options. A text in ask means
// that it is not clear yet.
func (b brain) settleOn(j Job, said string) (answer, ask string) {
	l := b.l
	if j.State != JobWaiting || len(j.Questions) != 1 || len(j.Questions[0].Options) == 0 {
		return Free(said), ""
	}
	q := j.Questions[0]
	found := q.pick(said)
	kind := Parse(said).Kind
	switch {
	case len(found) == 1, len(found) > 1 && q.Many && !q.Strict:
		var labels []string
		for _, o := range found {
			labels = append(labels, o.Label)
		}
		return strings.Join(labels, ", "), ""
	case len(found) > 1 || q.Strict || kind == Yes || kind == No:
		say, _ := l.speak(Question{Options: q.Options})
		return "", l.say("Welke keuze bedoel je? ", "Which option do you mean? ") + say
	}
	return Free(said), ""
}
