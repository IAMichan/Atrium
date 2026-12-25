package agent

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
	"time"
)

// oldChat answers like a chat of which each batch goes 100 further back, from 1000 to 700.
func oldChat(t *testing.T, stuck bool) (c *client, batches *int, fetched *[]string) {
	t.Helper()
	breath := historyBreath
	historyBreath = time.Millisecond
	t.Cleanup(func() { historyBreath = breath })
	batches, fetched = new(int), &[]string{}
	mux := http.NewServeMux()
	mux.HandleFunc("POST /v1/agent/chats/c/history", func(w http.ResponseWriter, _ *http.Request) {
		*batches++
		if stuck {
			_, _ = fmt.Fprint(w, `{"added":0,"more":true}`)
			return
		}
		_, _ = fmt.Fprintf(w, `{"added":10,"more":%v}`, *batches < 3)
	})
	mux.HandleFunc("GET /v1/agent/messages", func(w http.ResponseWriter, _ *http.Request) {
		at := int64(1_700_000_001_000)
		if !stuck {
			at -= int64(*batches) * 100
		}
		_, _ = fmt.Fprintf(w, `{"messages":[{"id":"m","timestamp":%d}]}`, at)
	})
	mux.HandleFunc("GET /v1/agent/shared", func(w http.ResponseWriter, _ *http.Request) {
		_, _ = fmt.Fprint(w, `{"next_cursor":"5.1","messages":[
			{"id":"m1","attachments":[{"id":"x"},{"state":"on_demand","retry_ref":"r1"}]},
			{"id":"m2","attachments":[{"state":"failed","retry_ref":"r2"},{"state":"gone"},{"state":"queued","retry_ref":"r3"}]}]}`)
	})
	mux.HandleFunc("POST /v1/agent/messages/{id}/retry-media", func(w http.ResponseWriter, r *http.Request) {
		var in struct{ Ref string }
		_ = json.NewDecoder(r.Body).Decode(&in)
		*fetched = append(*fetched, r.PathValue("id")+" "+in.Ref)
		_, _ = fmt.Fprint(w, `{}`)
	})
	ts := httptest.NewServer(mux)
	t.Cleanup(ts.Close)
	dir := t.TempDir()
	raw, _ := json.Marshal(accessData{URL: ts.URL, Token: "t", Level: LevelRead})
	if err := os.WriteFile(filepath.Join(dir, accessFile), raw, 0o600); err != nil {
		t.Fatal(err)
	}
	return &client{dir: dir}, batches, fetched
}

func runTool(t *testing.T, c *client, name, in string) map[string]any {
	t.Helper()
	tool, _ := findTool(name)
	out, err := tool.do(context.Background(), c, json.RawMessage(in))
	if err != nil {
		t.Fatalf("%s: %v", name, err)
	}
	return out.(map[string]any)
}

func TestHistoryGoesAsFarBackAsAsked(t *testing.T) {
	until := time.UnixMilli(1_700_000_000_800).UTC().Format(time.RFC3339Nano)
	for _, test := range []struct {
		in      string
		batches int
		more    bool
	}{
		{`{"chat_id":"c"}`, 1, true},
		{`{"chat_id":"c","until":"` + until + `"}`, 2, true},
		{`{"chat_id":"c","all":true}`, 3, false},
	} {
		c, batches, _ := oldChat(t, false)
		out := runTool(t, c, "load_history", test.in)
		if *batches != test.batches || out["more"] != test.more || fmt.Sprint(out["added"]) != fmt.Sprint(10*test.batches) || out["oldest_at"] == nil {
			t.Errorf("%s: %d batches, %v", test.in, *batches, out)
		}
	}
}

func TestHistoryStopsWhenNothingComesIn(t *testing.T) {
	c, batches, _ := oldChat(t, true)
	c.patient = true // without a limit on the time
	out := runTool(t, c, "load_history", `{"chat_id":"c","all":true}`)
	if *batches > historyEmpty+1 || out["more"] != true || out["note"] == nil {
		t.Errorf("%d batches, %v", *batches, out)
	}
}

func TestOnlyFilesThatCanComeAreFetched(t *testing.T) {
	c, _, fetched := oldChat(t, false)
	out := runTool(t, c, "fetch_files", `{"kind":"media","chat_id":"c"}`)
	if got := fmt.Sprint(*fetched); got != "[m1 r1 m2 r2]" {
		t.Errorf("fetched %s", got)
	}
	if fmt.Sprintf("%v %v %v %v %v", out["asked"], out["here"], out["coming"], out["not_possible"], out["next_cursor"]) != "2 1 1 1 5.1" {
		t.Errorf("got %v", out)
	}
}
