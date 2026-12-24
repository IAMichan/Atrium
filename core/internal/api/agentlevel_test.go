package api_test

import (
	"encoding/json"
	"net/http"
	"strings"
	"testing"

	"github.com/IAMichan/atrium/core/internal/agent"
)

func TestAnAgentAsksForAHigherLevel(t *testing.T) {
	t.Parallel()
	ts, dir := serveAgent(t)
	c := startMCP(t, dir)
	var level struct{ Level string }
	now := func() string {
		t.Helper()
		call(t, ts, "GET", "/v1/agent-access", nil, &level)
		return level.Level
	}
	ask := func(want string) (asked struct{ ID, Status, Level string }) {
		t.Helper()
		text, failed := c.tool("request_level", map[string]string{"level": want})
		if err := json.Unmarshal([]byte(text), &asked); err != nil || failed || asked.Status != agent.StatusWaiting || asked.Level != want {
			t.Fatalf("request_level %s: %q", want, text)
		}
		return asked
	}
	answer := func(id, status string) int {
		t.Helper()
		return call(t, ts, "POST", "/v1/agent-requests/"+id, map[string]string{"status": status}, nil)
	}
	call(t, ts, "PUT", "/v1/agent-access", map[string]any{"enabled": true, "level": "accounts"}, nil)

	// The highest level is never for an agent to ask, also not past the tool.
	if text, failed := c.tool("request_level", map[string]string{"level": "full"}); !failed {
		t.Errorf("full was accepted: %q", text)
	}
	if code := agentPost(t, ts.URL, agentKey(t, dir), `{"action":"level","level":"full"}`); code != 400 {
		t.Errorf("full over the API: %d", code)
	}

	// Asking changes nothing, and neither does a no.
	asked := ask("read")
	if again := ask("read"); again.ID != asked.ID {
		t.Error("asking twice gave two questions")
	}
	if got := now(); got != "accounts" {
		t.Fatalf("the level changed without a yes: %s", got)
	}
	if code := answer(asked.ID, "declined"); code != 200 || now() != "accounts" {
		t.Errorf("after a no: %d, %s", code, level.Level)
	}

	// A yes gives that level and no more, and the agent goes on with it.
	asked = ask("read")
	if code := answer(asked.ID, "accepted"); code != 200 || now() != "read" {
		t.Fatalf("after a yes: %d, %s", code, level.Level)
	}
	if text, failed := c.tool("check_request", map[string]string{"request_id": asked.ID}); failed || !strings.Contains(text, `"done"`) {
		t.Errorf("check_request: %q", text)
	}
	if text, failed := c.tool("list_chats", nil); failed {
		t.Errorf("reading after a yes: %q", text)
	}
	if text, failed := c.tool("request_level", map[string]string{"level": "read"}); !failed {
		t.Errorf("a level that it has was accepted: %q", text)
	}

	// Once the person chooses a level, an older question is over.
	asked = ask("ask")
	call(t, ts, "PUT", "/v1/agent-access", map[string]any{"enabled": true, "level": "accounts"}, nil)
	if code := answer(asked.ID, "accepted"); code != 409 || now() != "accounts" {
		t.Errorf("a yes to an old question: %d, %s", code, level.Level)
	}
}

// agentPost asks something with the key of the agent, without its program.
func agentPost(t *testing.T, url, key, body string) int {
	t.Helper()
	req, _ := http.NewRequest("POST", url+"/v1/agent/requests", strings.NewReader(body))
	req.Header.Set("Authorization", "Bearer "+key)
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	_ = res.Body.Close()
	return res.StatusCode
}
