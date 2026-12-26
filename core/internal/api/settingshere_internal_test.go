package api

import (
	"encoding/json"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/rs/zerolog"

	"github.com/IAMichan/atrium/core/internal/events"
	"github.com/IAMichan/atrium/core/internal/sync"
)

// A browser and the app can show the same Atrium: what one of them changes, the other has to hear.
func TestChangedSettingsReachOtherScreens(t *testing.T) {
	t.Parallel()
	hub := events.NewHub()
	eng, err := sync.New(sync.Options{Log: zerolog.Nop(), Hub: hub, Dir: t.TempDir()})
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = eng.Close() }()
	s := &Server{Options: Options{Sync: eng, Hub: hub}}
	_, _, ch, stop := hub.Subscribe(0)
	defer stop()
	put := func(body string) error {
		_, err := s.syncPutSettings(httptest.NewRecorder(), httptest.NewRequest("PUT", "/", strings.NewReader(body)))
		return err
	}
	if put(`{"changes":{"pref:apiKey":"x"},"from":"a"}`) == nil {
		t.Fatal("a refused setting was taken")
	}
	if err = put(`{"changes":{"chatpref:bob":{"incognito":true},"pref:theme":null},"from":"a"}`); err != nil {
		t.Fatal(err)
	}
	e := <-ch
	raw, _ := json.Marshal(e.Data)
	if want := `{"changes":{"chatpref:bob":{"incognito":true},"pref:theme":null},"from":"a"}`; e.Type != "sync.settings.here" || string(raw) != want {
		t.Errorf("got %s %s", e.Type, raw)
	}
}

// An older app that shows this Atrium removes settings that it does not know, and does not say who
// it is. What it does know it can still put back to the default.
func TestAnOlderScreenCannotRemoveANewerSetting(t *testing.T) {
	t.Parallel()
	eng, err := sync.New(sync.Options{Log: zerolog.Nop(), Dir: t.TempDir()})
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = eng.Close() }()
	s := &Server{Options: Options{Sync: eng}}
	put := func(body, want string) {
		t.Helper()
		if _, err := s.syncPutSettings(httptest.NewRecorder(), httptest.NewRequest("PUT", "/", strings.NewReader(body))); err != nil {
			t.Fatal(err)
		}
		doc, _ := eng.Settings()
		if raw, _ := json.Marshal(doc); string(raw) != want {
			t.Fatalf("got %s, want %s", raw, want)
		}
	}
	bar := `{"pref:phoneTabs":["chats","calls"]}`
	put(`{"changes":{"pref:phoneTabs":["chats","calls"],"pref:theme":"dark"},"from":"a"}`, `{"pref:phoneTabs":["chats","calls"],"pref:theme":"dark"}`)
	put(`{"changes":{"pref:phoneTabs":null,"pref:theme":null}}`, bar)
	put(`{"changes":{"pref:phoneTabs":null},"from":"a"}`, "{}")
}
