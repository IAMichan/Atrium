package api

import (
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
)

var (
	routeInCode = regexp.MustCompile(`"(GET|POST|PUT|PATCH|DELETE) (/v1/|"\+prefix\+"/)([^"]*)"`)
	routeInDocs = regexp.MustCompile("`(GET|POST|PUT|PATCH|DELETE) (/v1/[^`? ]*)")
	eventInCode = regexp.MustCompile(`(?:(?i:publish|publishlatest|emit)\(|sourceChanged = )"([a-z.]+)"`)
	eventInDocs = regexp.MustCompile("(?m)^\\| `([a-z]+\\.[a-z.]+|typing|receipt)` \\|")
	parameter   = regexp.MustCompile(`\{[^}]*\}`)
)

// The docs name every route and event of the core, and nothing that is not there.
func TestDocsNameEveryRouteAndEvent(t *testing.T) {
	t.Parallel()
	docs := ""
	for _, path := range []string{"../../../docs/api.md", "../../../docs/api-mail.md"} {
		raw, err := os.ReadFile(path) //nolint:gosec // a file of this repository
		if err != nil {
			t.Fatal(err)
		}
		docs += string(raw)
	}
	documented := map[string]bool{}
	for _, m := range routeInDocs.FindAllStringSubmatch(docs, -1) {
		documented[m[1]+" "+parameter.ReplaceAllString(m[2], "{}")] = true
	}
	events := map[string]bool{}
	for _, m := range eventInDocs.FindAllStringSubmatch(docs, -1) {
		events[m[1]] = true
	}

	routes, all := map[string]bool{}, ""
	err := filepath.WalkDir("..", func(path string, _ fs.DirEntry, err error) error {
		if err != nil || !strings.HasSuffix(path, ".go") || strings.HasSuffix(path, "_test.go") {
			return err
		}
		raw, err := os.ReadFile(path) //nolint:gosec // a file of this repository
		if err != nil {
			return err
		}
		all += string(raw)
		for _, m := range eventInCode.FindAllStringSubmatch(string(raw), -1) {
			if !events[m[1]] {
				t.Errorf("%s: the event %s is not in the docs", path, m[1])
			}
		}
		if filepath.Base(filepath.Dir(path)) != "api" {
			return nil
		}
		for _, m := range routeInCode.FindAllStringSubmatch(string(raw), -1) {
			if m[2] != "/v1/" {
				m[2] = "/v1/mail/" // agents have the same ones, under their own address
			}
			route := m[1] + " " + parameter.ReplaceAllString(m[2]+m[3], "{}")
			routes[route] = true
			// What an agent can do is mostly the same as above, and the docs take that together.
			if !documented[route] && !strings.HasPrefix(m[3], "agent/") {
				t.Errorf("%s: %s is not in the docs", path, route)
			}
		}
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	for route := range documented {
		if !routes[route] {
			t.Errorf("the docs name %s, which the core does not have", route)
		}
	}
	for event := range events {
		if !strings.Contains(all, `"`+event+`"`) {
			t.Errorf("the docs name the event %s, which the core does not send", event)
		}
	}
	if len(routes) < 200 || len(events) < 30 {
		t.Errorf("found only %d routes and %d events", len(routes), len(events))
	}
}
