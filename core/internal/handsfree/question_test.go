package handsfree

import (
	"context"
	"database/sql"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func options(labels ...string) (out []Option) {
	for _, l := range labels {
		out = append(out, Option{Label: l})
	}
	return out
}

func TestPick(t *testing.T) {
	colours := Question{Options: options("Blauw (Recommended)", "Donkerrood", "Groen met wit")}
	merge := Question{Options: options("Nu mergen", "Niet mergen", "Later")}
	weeks := Question{Options: options("1 week", "3 weken", "2 weken")}
	sizes := Question{Options: options("Small", "Medium", "Large"), Many: true}
	yes := Question{Options: options("Ja, zet live", "Nee, wacht nog")}
	for _, c := range []struct {
		q    Question
		said string
		want string
	}{
		{colours, "blauw", "Blauw (Recommended)"},
		{colours, "Doe maar de blauwe.", "Blauw (Recommended)"},
		{colours, "de tweede", "Donkerrood"},
		{colours, "keuze 2", "Donkerrood"},
		{colours, "Ik kies optie drie graag", "Groen met wit"},
		{colours, "de laatste", "Groen met wit"},
		{colours, "groen", "Groen met wit"},
		{colours, "donker rood", "Donkerrood"},
		{colours, "wat jij aanraadt", "Blauw (Recommended)"},
		{colours, "the recommended one", "Blauw (Recommended)"},
		{colours, "the first one", "Blauw (Recommended)"},
		{colours, "blauw maar dan iets lichter", ""},
		{colours, "niet blauw", ""},
		{colours, "paars", ""},
		{colours, "keuze 7", ""},
		{colours, "ja", ""},
		{merge, "mergen", "Nu mergen"},
		{merge, "niet mergen", "Niet mergen"},
		{merge, "later", "Later"},
		{weeks, "twee weken", "2 weken"},
		{weeks, "twee", "2 weken"},
		{weeks, "de tweede", "3 weken"},
		{yes, "ja", "Ja, zet live"},
		{yes, "nee", "Nee, wacht nog"},
		{sizes, "small en large", "Small|Large"},
		{sizes, "de eerste, de tweede en de derde", "Small|Medium|Large"},
		{sizes, "allemaal", "Small|Medium|Large"},
		{sizes, "small en iets op maat", ""},
	} {
		var got []string
		for _, o := range c.q.pick(c.said) {
			got = append(got, o.Label)
		}
		if s := strings.Join(got, "|"); s != c.want {
			t.Errorf("%q picks %q, want %q", c.said, s, c.want)
		}
	}
}

// What T3 Code keeps about a question, as it writes it.
func TestAsked(t *testing.T) {
	dir := t.TempDir()
	t.Setenv("T3CODE_HOME", dir)
	if err := os.MkdirAll(filepath.Join(dir, "userdata"), 0o700); err != nil {
		t.Fatal(err)
	}
	db, err := sql.Open("sqlite", filepath.Join(dir, "userdata", "statev2.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = db.Close() }()
	for _, q := range []string{
		`CREATE TABLE orchestration_v2_projection_turn_items (turn_item_id TEXT PRIMARY KEY, thread_id TEXT, type TEXT, ordinal INTEGER, payload_json TEXT)`,
		`INSERT INTO orchestration_v2_projection_turn_items VALUES
			('1', 't1', 'user_input_request', 1, '{"type":"user_input_request","status":"completed","requestId":"old","questions":[{"id":"a","header":"h","question":"Oud?","options":[],"multiSelect":false}]}'),
			('2', 't1', 'user_input_request', 2, '{"type":"user_input_request","status":"running","requestId":"new","questions":[{"id":"b","header":"Kleur","question":"Welke kleur?","options":[{"label":"Blauw","description":"Zoals het logo"},{"label":"Rood","description":""}],"multiSelect":true,"allowCustomAnswer":false}]}'),
			('3', 't1', 'approval_request', 3, '{"type":"approval_request","status":"running","requestId":"p","prompt":"Mag ik npm install draaien?"}'),
			('4', 't2', 'user_input_request', 4, '{"type":"user_input_request","status":"running","requestId":"other","questions":[{"question":"Van een ander?"}]}')`,
	} {
		if _, err = db.Exec(q); err != nil {
			t.Fatal(err)
		}
	}
	got, wants := (&T3{}).asked(context.Background(), "t1", []string{"new"})
	if len(got) != 1 || got[0].Text != "Welke kleur?" || len(got[0].Options) != 2 || got[0].Options[0].About != "Zoals het logo" || !got[0].Many || !got[0].Strict {
		t.Errorf("read %+v", got)
	}
	if wants != "Mag ik npm install draaien?" {
		t.Errorf("wants %q", wants)
	}
	if got, _ = (&T3{}).asked(context.Background(), "t1", []string{"other"}); got != nil {
		t.Errorf("a question of another thread: %+v", got)
	}
	if got, _ = (&T3{CLI: "x"}).asked(context.Background(), "t1", nil); got != nil {
		t.Errorf("without a question: %+v", got)
	}
}
