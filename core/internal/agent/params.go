package agent

import (
	"encoding/json"
	"fmt"
	"slices"
	"strings"
	"time"
)

// The kinds of a parameter.
const (
	kindText    = "string"
	kindInt     = "integer"
	kindNumber  = "number"
	kindBool    = "boolean"
	kindTime    = "time"    // a string, see parseTime
	kindList    = "strings" // a list of texts
	kindObject  = "object"
	kindObjects = "objects"
)

// param is one argument of a tool. The MCP schema and the options of the command come from it.
type param struct {
	name     string
	kind     string
	help     string
	required bool
	enum     []string
	schema   map[string]any // for the kinds object and objects: what is in it
}

func text(name, help string) param   { return param{name: name, kind: kindText, help: help} }
func number(name, help string) param { return param{name: name, kind: kindNumber, help: help} }
func whole(name, help string) param  { return param{name: name, kind: kindInt, help: help} }
func yesNo(name, help string) param  { return param{name: name, kind: kindBool, help: help} }
func list(name, help string) param   { return param{name: name, kind: kindList, help: help} }
func moment(name, help string) param {
	return param{name: name, kind: kindTime, help: strings.TrimSpace(help + " " + timeHelp)}
}

// need marks a parameter as required.
func need(p param) param {
	p.required = true
	return p
}

// oneOf limits a text to a few values.
func oneOf(p param, values ...string) param {
	p.enum = values
	return p
}

func inputSchema(params []param) map[string]any {
	props, required := map[string]any{}, []string{}
	for _, p := range params {
		s := map[string]any{"type": p.kind, "description": p.help}
		switch p.kind {
		case kindTime:
			s["type"] = "string"
		case kindList:
			s["type"], s["items"] = "array", map[string]any{"type": "string"}
		case kindObjects:
			s["type"], s["items"] = "array", p.schema
		case kindObject:
			for k, v := range p.schema {
				s[k] = v
			}
		}
		if p.enum != nil {
			s["enum"] = p.enum
		}
		props[p.name] = s
		if p.required {
			required = append(required, p.name)
		}
	}
	out := map[string]any{"type": "object", "properties": props, "additionalProperties": false}
	if len(required) > 0 {
		out["required"] = required
	}
	return out
}

// args are the checked arguments of one call.
type args map[string]any

// parseArgs checks the arguments, so a mistake gives an answer the agent can act on.
func parseArgs(params []param, raw json.RawMessage) (args, error) {
	in := args{}
	if len(raw) > 0 {
		if err := json.Unmarshal(raw, &in); err != nil {
			return nil, fmt.Errorf("the arguments must be a JSON object")
		}
	}
	names := []string{}
	for _, p := range params {
		names = append(names, p.name)
		v, given := in[p.name]
		if v == nil {
			delete(in, p.name)
			given = false
		}
		if !given {
			if p.required {
				return nil, fmt.Errorf("%s is missing: %s", p.name, p.help)
			}
			continue
		}
		if s, ok := v.(string); ok && p.required && s == "" && strings.HasSuffix(p.name, "_id") {
			return nil, fmt.Errorf("%s is empty: %s", p.name, p.help)
		}
		if !p.fits(v) {
			return nil, fmt.Errorf("%s has the wrong type or value: %s", p.name, p.expects())
		}
		if p.kind == kindTime && !slices.Contains(p.enum, v.(string)) {
			ms, err := parseTime(v.(string), time.Now())
			if err != nil {
				return nil, fmt.Errorf("%s: %w", p.name, err)
			}
			in[p.name] = ms
		}
	}
	for name := range in {
		if !slices.Contains(names, name) {
			return nil, fmt.Errorf("unknown argument %q. This tool takes: %s", name, strings.Join(names, ", "))
		}
	}
	return in, nil
}

func (p param) fits(v any) bool {
	switch p.kind {
	case kindText:
		s, ok := v.(string)
		return ok && (p.enum == nil || slices.Contains(p.enum, s))
	case kindTime:
		_, ok := v.(string)
		return ok
	case kindInt:
		n, ok := v.(float64)
		return ok && n == float64(int64(n))
	case kindNumber:
		_, ok := v.(float64)
		return ok
	case kindBool:
		_, ok := v.(bool)
		return ok
	case kindList:
		items, ok := v.([]any)
		return ok && !slices.ContainsFunc(items, func(i any) bool { _, isText := i.(string); return !isText })
	case kindObject:
		_, ok := v.(map[string]any)
		return ok
	case kindObjects:
		items, ok := v.([]any)
		return ok && !slices.ContainsFunc(items, func(i any) bool { _, isMap := i.(map[string]any); return !isMap })
	}
	return false
}

func (p param) expects() string {
	switch {
	case p.enum != nil:
		return "one of " + strings.Join(p.enum, ", ")
	case p.kind == kindList:
		return "a list of strings"
	case p.kind == kindObjects:
		return "a list of objects"
	case p.kind == kindTime:
		return timeHelp
	}
	return "expected " + p.kind
}

func (a args) has(name string) bool { _, ok := a[name]; return ok }

func (a args) str(name string) string { return asString(a[name]) }

func (a args) flag(name string) bool { b, _ := a[name].(bool); return b }

func (a args) num(name string, otherwise int) int {
	if n, ok := a[name].(float64); ok {
		return int(n)
	}
	return otherwise
}

func (a args) strs(name string) []string {
	items, _ := a[name].([]any)
	out := make([]string, len(items))
	for i, v := range items {
		out[i] = asString(v)
	}
	return out
}

// pick copies the given arguments, for a body with the same names. "from:to" renames one.
func (a args) pick(names ...string) map[string]any {
	out := map[string]any{}
	for _, name := range names {
		from, to, renamed := strings.Cut(name, ":")
		if !renamed {
			to = from
		}
		if v, ok := a[from]; ok {
			out[to] = v
		}
	}
	return out
}
