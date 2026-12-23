package sync

import (
	"bytes"
	"errors"
	"os"
	"strings"
	"testing"

	"github.com/rs/zerolog"
	"github.com/zalando/go-keyring"
)

func testLogin() *Credentials {
	return &Credentials{Server: "https://sync.example", User: "alex", UserID: "u1", Token: "tok-123", DataKey: bytes.Repeat([]byte{7}, 32), DeviceID: "d1"}
}

func onDisk(t *testing.T, dir string) string {
	t.Helper()
	raw, err := os.ReadFile(credPath(dir))
	if err != nil {
		t.Fatal(err)
	}
	return string(raw)
}

// keychainKeeper works like on macOS and Linux, whatever this test runs on.
func keychainKeeper(dir string) *keeper {
	return &keeper{dir: dir, keychain: true, wait: keychainWait}
}

func mustLoad(t *testing.T, k *keeper) *Credentials {
	t.Helper()
	c, err := k.load()
	if err != nil || c == nil || c.Token != "tok-123" || !bytes.Equal(c.DataKey, testLogin().DataKey) {
		t.Fatalf("round trip: %+v %v", c, err)
	}
	return c
}

func TestCredentialsRoundTrip(t *testing.T) {
	dir := t.TempDir()
	if err := newKeeper(dir, false).save(testLogin()); err != nil {
		t.Fatal(err)
	}
	if hasDPAPI && strings.Contains(onDisk(t, dir), "tok-123") {
		t.Error("credentials are readable in the file")
	}
	mustLoad(t, newKeeper(dir, false))
	// Damaged or foreign sealed data is treated as signed out, never a crash.
	for _, damaged := range []string{dpapiPrefix + "AAAA", keychainPrefix, keychainPrefix + "x", keychainPrefix + "x:%%", "{"} {
		if err := os.WriteFile(credPath(dir), []byte(damaged), 0o600); err != nil {
			t.Fatal(err)
		}
		if c, err := newKeeper(dir, false).load(); c != nil || err != nil {
			t.Errorf("%q: %+v %v", damaged, c, err)
		}
	}
}

func TestPlainCredentialsAreSealedOnNextLoad(t *testing.T) {
	if !hasDPAPI {
		t.Skip("only on Windows")
	}
	dir := t.TempDir()
	if err := (&keeper{dir: dir}).save(testLogin()); err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(onDisk(t, dir), "tok-123") {
		t.Fatal("this test needs a plain file")
	}
	mustLoad(t, newKeeper(dir, false))
	if strings.Contains(onDisk(t, dir), "tok-123") {
		t.Error("plain file was not sealed")
	}
}

func TestCredentialsAreSealedWithTheKeychain(t *testing.T) {
	keyring.MockInit()
	dir := t.TempDir()
	// The file of an older version is readable, until the first start of this one.
	if err := (&keeper{dir: dir}).save(testLogin()); err != nil {
		t.Fatal(err)
	}
	k := keychainKeeper(dir)
	mustLoad(t, k)
	sealed := onDisk(t, dir)
	if !strings.HasPrefix(sealed, keychainPrefix) || strings.Contains(sealed, "tok-123") || strings.Contains(sealed, "data_key") {
		t.Fatal("not sealed")
	}
	mustLoad(t, keychainKeeper(dir)) // after a restart

	// Signing out takes the key along, so an old copy of the file stays closed.
	k.forget()
	if err := os.WriteFile(credPath(dir), []byte(sealed), 0o600); err != nil {
		t.Fatal(err)
	}
	if c, err := keychainKeeper(dir).load(); c != nil || err != nil {
		t.Errorf("a copy opened after signing out: %+v %v", c, err)
	}
}

func TestCredentialsWithoutAKeychain(t *testing.T) {
	keyring.MockInitWithError(errors.New("no keychain"))
	t.Cleanup(keyring.MockInit)
	dir := t.TempDir()
	if err := keychainKeeper(dir).save(testLogin()); err != nil {
		t.Fatal(err)
	}
	mustLoad(t, keychainKeeper(dir))
}

// A keychain that is locked at the start costs nobody their sign-in.
func TestALockedKeychainIsNotSignedOut(t *testing.T) {
	keyring.MockInit()
	dir := t.TempDir()
	k := keychainKeeper(dir)
	if err := k.save(testLogin()); err != nil {
		t.Fatal(err)
	}
	name, sealed := k.name, onDisk(t, dir)
	value, err := keyring.Get(keychainService, name)
	if err != nil {
		t.Fatal(err)
	}
	keyring.MockInitWithError(errors.New("locked"))
	t.Cleanup(keyring.MockInit)
	e, err := New(Options{Log: zerolog.Nop(), Dir: dir})
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = e.Close() }()
	if e.creds != nil || !e.locked || e.unlock() {
		t.Fatal("opened without the keychain")
	}
	if onDisk(t, dir) != sealed {
		t.Fatal("the file changed")
	}
	keyring.MockInit()
	if err = keyring.Set(keychainService, name, value); err != nil {
		t.Fatal(err)
	}
	if !e.unlock() || e.creds == nil || e.creds.Token != "tok-123" || e.WebLogin() == nil {
		t.Fatal("not signed in after the keychain opened")
	}
}
