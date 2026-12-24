package main

import (
	"fmt"
	"net/http"
	"testing"
)

func TestOneCallerDoesNotStopTheOthers(t *testing.T) {
	var c callers
	for range callsAtOnce {
		if !c.allow("a") {
			t.Fatal("too strict")
		}
	}
	if c.allow("a") {
		t.Error("no limit")
	}
	if !c.allow("b") {
		t.Error("somebody else has to wait too")
	}
	for i := range maxCallers + 100 {
		c.allow(fmt.Sprint(i))
	}
	if len(c.all) > maxCallers+1 {
		t.Errorf("%d addresses kept", len(c.all))
	}
}

func TestCallerOf(t *testing.T) {
	for _, c := range []struct{ remote, forwarded, want string }{
		{"203.0.113.5:99", "", "203.0.113.5"},
		{"203.0.113.5:99", "198.51.100.1", "203.0.113.5"}, // no proxy, so anybody can write that
		{"10.0.0.2:99", "198.51.100.1", "198.51.100.1"},
		{"10.0.0.2:99", "1.2.3.4, 198.51.100.1", "198.51.100.1"},
		{"10.0.0.2:99", "1.2.3.4, 198.51.100.1, 10.0.0.9", "198.51.100.1"},
		{"10.0.0.2:99", "1.2.3.4, nonsense", "10.0.0.2"},
		{"10.0.0.2:99", "", "10.0.0.2"},
		{"[::1]:99", "2001:db8:1:2:3::4", "2001:db8:1:2::/64"},
	} {
		r := &http.Request{RemoteAddr: c.remote, Header: http.Header{}}
		if c.forwarded != "" {
			r.Header.Set("X-Forwarded-For", c.forwarded)
		}
		if got := callerOf(r); got != c.want {
			t.Errorf("%s via %q: %s, want %s", c.remote, c.forwarded, got, c.want)
		}
	}
}
