package infarisauth_test

import (
	"context"
	"errors"
	"strings"
	"testing"
	"time"

	"github.com/IAMichan/atrium/core/internal/infarisauth"
	"github.com/IAMichan/atrium/core/internal/infarisauth/authtest"
)

func TestOnlyGoodTokensOfThisProjectPass(t *testing.T) {
	p, other := authtest.New(t), authtest.New(t)
	v, err := infarisauth.NewVerifier(p.URL + "/")
	if err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()
	if sub, err := v.Subject(ctx, p.Token("a@example.com"), time.Now()); err != nil || sub != authtest.Subject("a@example.com") {
		t.Fatalf("good token: %q %v", sub, err)
	}
	bad := map[string]string{
		"empty":         "",
		"not a jwt":     "a.b.c",
		"other project": other.Token("a@example.com"),
		"no signature":  p.Token("a@example.com")[:strings.LastIndex(p.Token("a@example.com"), ".")+1],
	}
	for name, change := range map[string]map[string]any{
		"expired": {"exp": time.Now().Add(-time.Minute).Unix()}, "no expiry": {"exp": 0},
		"future": {"nbf": time.Now().Add(time.Hour).Unix()}, "issuer": {"iss": other.URL}, "audience": {"aud": []string{"else"}},
		"role": {"role": "service_role"}, "ref": {"ref": "ap_b"}, "anonymous": {"is_anonymous": true}, "no subject": {"sub": ""},
	} {
		c := p.Claims("a@example.com")
		for k, val := range change {
			c[k] = val
		}
		bad[name] = p.Sign(c)
	}
	// Somebody else's claims under a real signature.
	a, b := strings.Split(p.Token("a@example.com"), "."), strings.Split(p.Token("b@example.com"), ".")
	bad["swapped claims"] = a[0] + "." + b[1] + "." + a[2]
	for name, tok := range bad {
		if sub, err := v.Subject(ctx, tok, time.Now()); !errors.Is(err, infarisauth.ErrToken) || sub != "" {
			t.Errorf("%s: %q %v", name, sub, err)
		}
	}
}

func TestProjectURL(t *testing.T) {
	for _, u := range []string{"", "https://example.com", "http://example.com/auth/v1/" + authtest.Ref, "https://x@example.com/auth/v1/" + authtest.Ref, "https://example.com/auth/v1/ap_short"} {
		if _, _, err := infarisauth.Project(u); err == nil {
			t.Errorf("%q was accepted", u)
		}
	}
}
