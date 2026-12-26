package sync_test

import (
	"context"
	"encoding/json"
	"testing"
)

func TestReadsPrivately(t *testing.T) {
	d := newDevice(t, "one", "bob", "eve")
	const bob = "chatpref:signal|a-signal-me|dm:bob"
	check := func(what string, changes map[string]string, wantBob, wantEve bool) {
		t.Helper()
		raw := map[string]json.RawMessage{}
		for k, v := range changes {
			raw[k] = json.RawMessage(v)
		}
		if err := d.eng.PutSettings(raw); err != nil {
			t.Fatal(err)
		}
		for who, want := range map[string]bool{"bob": wantBob, "eve": wantEve} {
			if got := d.eng.ReadsPrivately(context.Background(), d.chat(who)); got != want {
				t.Errorf("%s: %s is private: %v, want %v", what, who, got, want)
			}
		}
	}
	check("nothing chosen", nil, false, false)
	check("one chat", map[string]string{bob: `{"incognito":true}`}, true, false)
	check("every chat but one", map[string]string{bob: `{"incognito":false}`, "pref:hideReceipts": `true`}, false, true)
	check("a choice about something else", map[string]string{bob: `{"sound":"pop"}`}, true, true)

	// The choice for a merged conversation has the name of one of its chats.
	ctx := context.Background()
	if _, err := d.st.MergeContacts(ctx, []string{d.chat("eve").ContactID, d.chat("bob").ContactID}); err != nil {
		t.Fatal(err)
	}
	check("merged", map[string]string{bob: `{"incognito":true}`, "pref:hideReceipts": `null`}, true, true)
}
