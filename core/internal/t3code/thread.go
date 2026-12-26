package t3code

import (
	"cmp"
	"encoding/json"
	"slices"
	"strings"
	"time"
	"unicode/utf16"

	"github.com/IAMichan/atrium/core/internal/model"
)

// line is something to show in the chat of a thread.
type line struct {
	id    string
	agent string // the provider that wrote it, empty for the person
	at    time.Time
	text  string
	files []attachment
	// quiet is for what does not have to be read now: steps on the way, and what was seen in T3 Code.
	quiet bool
	// asks is for what the agent waits for.
	asks bool
}

func finished(status string) bool {
	return status != "" && status != "idle" && !running(status)
}

// lines makes the chat out of what is known of a thread.
//
// What the agent says while it works is quiet, and only the answer at the end counts as a new
// message. Which one that is shows when the work is done, or when the agent went on after it, so
// the newest one waits until then.
func lines(p *projection, t *shellThread) []line {
	runs := make(map[string]*run, len(p.Runs))
	for i := range p.Runs {
		runs[p.Runs[i].ID] = &p.Runs[i]
	}
	latest := map[string]int64{} // the last step of a run
	place := map[string]int64{}  // the step that a message is
	for i := range p.Items {
		it := &p.Items[i]
		latest[it.Run] = max(latest[it.Run], it.Ordinal)
		if it.Message != "" {
			place[it.Message] = it.Ordinal
		}
	}
	answer := map[string]string{} // the last message of the agent in a run
	for i := range p.Messages {
		if m := &p.Messages[i]; m.Role == "assistant" && (strings.TrimSpace(m.Text) != "" || len(m.Attachments) > 0) {
			answer[m.Run] = m.ID
		}
	}
	planned := map[string]bool{}
	seen := func(at time.Time) bool { return t.VisitedAt != nil && !t.VisitedAt.Before(at) }
	agent := func(id string) string {
		if r := runs[id]; r != nil && r.Model.Instance != "" {
			return r.Model.Instance
		}
		return t.Model.Instance
	}

	var out []line
	for i := range p.Items {
		it := &p.Items[i]
		at := it.UpdatedAt
		if it.StartedAt != nil {
			at = *it.StartedAt
		}
		if it.Type == "proposed_plan" && !it.Streaming && strings.TrimSpace(it.Markdown) != "" {
			planned[it.Run] = true
			out = append(out, line{id: "plan:" + it.Plan, agent: agent(it.Run), at: at, text: it.Markdown, quiet: seen(it.UpdatedAt)})
		}
	}
	for i := range p.Messages {
		m := &p.Messages[i]
		if m.Streaming || m.Script || !empty(m.Notification) || strings.TrimSpace(m.Text) == "" && len(m.Attachments) == 0 {
			continue
		}
		l := line{id: m.ID, at: m.CreatedAt, text: m.Text, files: m.Attachments}
		r := runs[m.Run]
		switch {
		case m.Role == "user" && m.CreatedBy == "user":
		case m.Role == "user" && m.CreatedBy == "agent":
			l.agent, l.quiet = agent(m.Run), true
		case m.Role == "assistant":
			last := answer[m.Run] == m.ID
			if last && r != nil && !finished(r.Status) && latest[m.Run] <= place[m.ID] {
				continue
			}
			l.agent = agent(m.Run)
			l.quiet = !last || r != nil && !finished(r.Status) || planned[m.Run] || seen(m.UpdatedAt)
		default:
			continue
		}
		out = append(out, l)
	}
	for i := range p.Requests {
		req := &p.Requests[i]
		if req.Status != "pending" {
			continue
		}
		if r := requestOf(p, req); r != nil {
			out = append(out, line{id: "request:" + req.ID, agent: t.Model.Instance, at: req.CreatedAt, text: requestText(r), asks: true})
		}
	}
	for i := range p.Runs {
		r := &p.Runs[i]
		if r.Status != "failed" || r.CompletedAt == nil {
			continue
		}
		text := ""
		if r.ID == t.LatestRun {
			text = t.LastError
		}
		for j := range p.Items {
			if it := &p.Items[j]; it.Run == r.ID && it.Failure != nil && it.Failure.Message != "" {
				text = it.Failure.Message
			}
		}
		if text != "" {
			out = append(out, line{id: "error:" + r.ID, agent: agent(r.ID), at: *r.CompletedAt, text: "⚠️ " + text, quiet: seen(*r.CompletedAt)})
		}
	}
	slices.SortStableFunc(out, func(a, b line) int { return a.at.Compare(b.at) })
	return out
}

// requestOf says what an agent waits for. It is nil while T3 Code has not told yet what it asks: the
// request comes a moment before its text.
func requestOf(p *projection, req *runtimeRequest) *model.CoderRequest {
	out := &model.CoderRequest{ID: req.ID, Kind: "elsewhere"}
	told := req.Kind == "auth_refresh" || req.Kind == "dynamic_tool_call"
	for i := range p.Items {
		it := &p.Items[i]
		if it.Request != req.ID {
			continue
		}
		told = told || it.Type == "approval_request" || it.Type == "user_input_request"
		switch it.Type {
		case "approval_request":
			out.Prompt, out.Reason = it.Prompt, it.Reason
			if req.Capability.Type != "live" {
				continue
			}
			out.Kind = "approval"
			for _, o := range it.Options {
				out.Decisions = append(out.Decisions, model.CoderDecision{ID: o.Decision, Label: o.Label, Warning: o.Warning})
			}
			if len(out.Decisions) == 0 {
				out.Decisions = []model.CoderDecision{{ID: "accept", Label: "Allow"}, {ID: "acceptForSession", Label: "Allow for this session"}, {ID: "decline", Label: "Decline"}}
			}
		case "user_input_request":
			if req.Capability.Type == "not_resumable" {
				continue
			}
			for _, q := range it.Questions {
				cq := model.CoderQuestion{
					ID: q.ID, Header: q.Header, Question: q.Question, Multiple: q.Multiple, Options: []model.CoderOption{},
					Own: q.Own == nil || *q.Own, Optional: q.Required != nil && !*q.Required,
				}
				for _, o := range q.Options {
					v := o.Label
					if o.Value != nil {
						v = *o.Value
					}
					cq.Options = append(cq.Options, model.CoderOption{Value: v, Label: o.Label, Description: o.Description})
				}
				out.Questions = append(out.Questions, cq)
			}
			if len(out.Questions) > 0 {
				out.Kind = "questions"
			}
		}
	}
	if !told {
		return nil
	}
	return out
}

// requestText puts the question of an agent in the chat itself, for a notification and for later.
func requestText(r *model.CoderRequest) string {
	var b strings.Builder
	switch r.Kind {
	case "questions":
		for i, q := range r.Questions {
			if i > 0 {
				b.WriteString("\n\n")
			}
			b.WriteString("**" + q.Question + "**")
			for _, o := range q.Options {
				b.WriteString("\n- " + o.Label)
				if o.Description != "" {
					b.WriteString(": " + o.Description)
				}
			}
		}
	case "approval":
		b.WriteString("**May I do this?**")
		if r.Prompt != "" {
			b.WriteString("\n```\n" + r.Prompt + "\n```")
		}
		if r.Reason != "" {
			b.WriteString("\n" + r.Reason)
		}
	default:
		b.WriteString("I need something that you can only do in T3 Code.")
		if r.Prompt != "" {
			b.WriteString("\n\n" + r.Prompt)
		}
	}
	return b.String()
}

// detail is what the app shows above the message field and the list of threads does not tell.
type detail struct {
	request *model.CoderRequest
	planID  string
	plan    string
	queued  []model.CoderQueued
	held    bool
}

func detailOf(p *projection) detail {
	var d detail
	for i := range p.Requests {
		if p.Requests[i].Status == "pending" {
			d.request = requestOf(p, &p.Requests[i])
		}
	}
	for i := range p.Items {
		if it := &p.Items[i]; it.Type == "proposed_plan" && it.Markdown != "" {
			d.planID, d.plan = it.Plan, it.Markdown
		}
	}
	texts := map[string]string{}
	for i := range p.Messages {
		texts[p.Messages[i].ID] = p.Messages[i].Text
	}
	queued := slices.DeleteFunc(slices.Clone(p.Runs), func(r run) bool { return r.Status != "queued" })
	slices.SortFunc(queued, func(a, b run) int { return cmp.Compare(a.Ordinal, b.Ordinal) })
	for _, r := range queued {
		d.queued = append(d.queued, model.CoderQueued{ID: r.ID, Text: clip(texts[r.Message], 200)})
		d.held = d.held || r.QueueHeld
	}
	return d
}

// --- a thread that is followed live -------------------------------------------------

func upsert[T any](list *[]T, v T, id func(*T) string) {
	for i := range *list {
		if id(&(*list)[i]) == id(&v) {
			(*list)[i] = v
			return
		}
	}
	*list = append(*list, v)
}

// put reads one entry of an event and puts it in the place of what was there.
func put[T any](list *[]T, raw json.RawMessage, id func(*T) string) error {
	var v T
	if err := json.Unmarshal(raw, &v); err != nil {
		return err
	}
	upsert(list, v, id)
	return nil
}

// apply brings a projection up to date. It reports whether something changed that the chat shows.
// ok is false when a piece of the text is missing, so that the thread has to be read again.
func (p *projection) apply(it *threadItem) (changed, ok bool) {
	switch it.Kind {
	case "snapshot":
		*p = it.Projection
		return true, true
	case "text-delta":
		return p.append(it)
	case "event":
	default:
		return false, true
	}
	raw := it.Event.Payload
	var err error
	switch it.Event.Type {
	case "message.updated":
		err = put(&p.Messages, raw, func(m *message) string { return m.ID })
	case "turn-item.updated":
		err = put(&p.Items, raw, func(i *turnItem) string { return i.ID })
	case "run.created", "run.updated":
		err = put(&p.Runs, raw, func(r *run) string { return r.ID })
	case "runtime-request.updated":
		err = put(&p.Requests, raw, func(r *runtimeRequest) string { return r.ID })
	default:
		return false, true
	}
	return true, err == nil
}

func (p *projection) append(it *threadItem) (changed, ok bool) {
	add := func(text *string) bool {
		have := utf16.Encode([]rune(*text)) // T3 Code counts as JavaScript does
		if it.Offset > len(have) {
			return false
		}
		*text = string(utf16.Decode(have[:it.Offset])) + it.Chunk
		return true
	}
	switch it.Target {
	case "message":
		for i := range p.Messages {
			if m := &p.Messages[i]; m.ID == it.ID {
				ok = add(&m.Text)
				m.Streaming = m.Streaming && !it.Done
				return it.Done, ok
			}
		}
		return false, false
	case "plan":
		for i := range p.Items {
			if l := &p.Items[i]; l.ID == it.Mirror {
				return false, add(&l.Markdown)
			}
		}
	}
	return false, true
}
