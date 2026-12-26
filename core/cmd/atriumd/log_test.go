package main

import (
	"bytes"
	"errors"
	"strings"
	"testing"
	"time"

	"github.com/rs/zerolog"
)

func TestTheLogHasNothingPrivate(t *testing.T) {
	var out bytes.Buffer
	log := newLog(&out, zerolog.InfoLevel, time.TimeOnly)
	log.Warn().Str("network", "whatsapp").Stringer("chat_jid", jid("31612345678:4@s.whatsapp.net")).
		Str("phone", "+31 6 87654321").Str("chat_name", "Persimmon").Str("username", "clementine").
		Int64("user_id", 5550001234).Int("messages", 42).
		Any("payload", map[string]string{"text": "kumquat"}).
		Err(errors.New(`Get "https://bob:pear@media.example.com/file/quince?token=abc": dial tcp: timeout`)).
		Msgf("Failed to decrypt message from %s, sent to %s with %s", "31698765432@s.whatsapp.net", "+1 (555) 010-9999", strings.Repeat("Ab1", 20))
	log.Error().Err(errors.New("disk is full")).Str("network", "signal").Msg("Network failed to start")
	got := out.String()
	for _, private := range []string{
		"12345678", "87654321", "98765432", "Persimmon", "clementine", "5550001234", "kumquat", "pear", "quince", "abc", "010-9999", "Ab1",
	} {
		if strings.Contains(got, private) {
			t.Errorf("the log has %q in it:\n%s", private, got)
		}
	}
	for _, useful := range []string{
		"WRN", "Failed to decrypt message from …@s.whatsapp.net", "network=whatsapp", "messages=42", "https://media.example.com/…", "dial tcp: timeout",
		"ERR Network failed to start", "disk is full", "network=signal",
	} {
		if !strings.Contains(got, useful) {
			t.Errorf("the log misses %q:\n%s", useful, got)
		}
	}
}

type jid string

func (j jid) String() string { return string(j) }
