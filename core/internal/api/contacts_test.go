package api_test

import (
	"net/http"
	"testing"

	"github.com/IAMichan/atrium/core/internal/model"
)

// One person on two networks: joined and split again, and nobody is joined by mistake.
func TestContactsAreJoinedAndSplit(t *testing.T) {
	t.Parallel()
	ts := serve(t)
	var list []model.Contact
	call(t, ts, "GET", "/v1/contacts", nil, &list)
	var ids []string
	for _, c := range list {
		if len(c.Identities) == 1 && len(ids) < 2 {
			ids = append(ids, c.ID)
		}
	}
	if len(ids) != 2 {
		t.Fatal("setup: no two people")
	}
	for _, wrong := range [][]string{{}, {ids[0]}, {ids[0], ids[0]}, {ids[0], "nobody"}} {
		if code := call(t, ts, "POST", "/v1/contacts/merge", map[string]any{"contact_ids": wrong}, nil); code < 400 {
			t.Errorf("merge %v: %d", wrong, code)
		}
	}
	var one model.Contact
	if code := call(t, ts, "POST", "/v1/contacts/merge", map[string]any{"contact_ids": ids}, &one); code != http.StatusOK || len(one.Identities) != 2 || one.ID != ids[0] {
		t.Fatalf("merge: %d %+v", code, one)
	}
	if code := call(t, ts, "GET", "/v1/contacts/"+ids[1], nil, nil); code != http.StatusNotFound {
		t.Errorf("the second contact is still there: %d", code)
	}
	split := func(remote, account string) (code int, out struct{ Contact, Split model.Contact }) {
		t.Helper()
		code = call(t, ts, "POST", "/v1/contacts/"+one.ID+"/unmerge", map[string]any{"remote_id": remote, "account_id": account}, &out)
		return code, out
	}
	away := one.Identities[1]
	if code, _ := split(away.RemoteID, "another account"); code != http.StatusNotFound {
		t.Errorf("split for another account: %d", code)
	}
	code, out := split(away.RemoteID, away.AccountID)
	if code != http.StatusOK || len(out.Contact.Identities) != 1 || len(out.Split.Identities) != 1 || out.Split.Identities[0].RemoteID != away.RemoteID || out.Split.ID == out.Contact.ID {
		t.Errorf("split: %d %+v", code, out)
	}
	if code, _ = split(out.Contact.Identities[0].RemoteID, ""); code < 400 {
		t.Errorf("the last account was split off: %d", code)
	}
}
