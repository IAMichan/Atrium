package webhost

import (
	"context"
	"encoding/json"
	"errors"
	"testing"
	"time"
)

func TestCallAndAnswer(t *testing.T) {
	h := New()
	go func() {
		for _, c := range h.Poll(context.Background(), 5*time.Second) {
			if c.Op != "run" || c.Session != "s1" {
				h.Resolve(c.ID, Result{Error: "wrong request"})
				continue
			}
			h.Resolve(c.ID, Result{Data: json.RawMessage(`{"n":3}`)})
		}
	}()
	var out struct{ N int }
	if err := h.Call(context.Background(), "x", "s1", "run", nil, &out); err != nil || out.N != 3 {
		t.Fatalf("got %+v, %v", out, err)
	}
}

func TestCallPassesErrorsOn(t *testing.T) {
	h := New()
	go func() {
		for _, c := range h.Poll(context.Background(), 5*time.Second) {
			h.Resolve(c.ID, Result{Error: "refused"})
		}
	}()
	if err := h.Call(context.Background(), "x", "s", "run", nil, nil); err == nil || err.Error() != "refused" {
		t.Fatalf("got %v", err)
	}
}

func TestCallWithoutAnAppGivesUpAndLeavesNothingBehind(t *testing.T) {
	h := New()
	h.pickUp = 20 * time.Millisecond
	if err := h.Call(context.Background(), "x", "s", "run", nil, nil); !errors.Is(err, ErrNoHost) {
		t.Fatalf("got %v", err)
	}
	if got := h.Poll(context.Background(), time.Millisecond); len(got) != 0 {
		t.Errorf("a request that gave up was still handed out: %+v", got)
	}
}

func TestPollOfAnAppThatLeftTakesNothing(t *testing.T) {
	h := New()
	gone, cancel := context.WithCancel(context.Background())
	cancel()
	done := make(chan error, 1)
	go func() { done <- h.Call(context.Background(), "x", "s", "run", nil, nil) }()
	time.Sleep(20 * time.Millisecond)
	if got := h.Poll(gone, time.Second); len(got) != 0 {
		t.Fatalf("got %+v", got)
	}
	for _, c := range h.Poll(context.Background(), time.Second) {
		h.Resolve(c.ID, Result{})
	}
	if err := <-done; err != nil {
		t.Fatal(err)
	}
}

func TestEventsKeepTheirOrder(t *testing.T) {
	h := New()
	got := make(chan string, 100)
	cancel := h.Subscribe("s", func(e Event) { got <- e.Type })
	want := []string{"a", "b", "c", "d", "e"}
	for _, typ := range want {
		h.Dispatch(Event{Session: "s", Type: typ})
		h.Dispatch(Event{Session: "other", Type: "no"})
	}
	for _, typ := range want {
		if g := <-got; g != typ {
			t.Fatalf("got %s, want %s", g, typ)
		}
	}
	cancel()
	h.Dispatch(Event{Session: "s", Type: "late"})
	select {
	case g := <-got:
		t.Errorf("got %s after the end", g)
	case <-time.After(20 * time.Millisecond):
	}
}
