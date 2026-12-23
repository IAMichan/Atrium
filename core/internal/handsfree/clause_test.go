package handsfree

import (
	"testing"

	"github.com/IAMichan/atrium/core/internal/model"
)

func TestDirect(t *testing.T) {
	for in, want := range map[string]string{
		"ik er zondag ben":            "ik ben er zondag",
		"ik later kom.":               "ik kom later.",
		"we het morgen gaan doen":     "we gaan het morgen doen",
		"ik koffie meeneem":           "ik neem koffie mee",
		"ik haar zo terugbel":         "ik bel haar zo terug",
		"ik kom":                      "ik kom",
		"het goed is en ik blij":      "het goed is en ik blij",
		"de trein te laat is":         "de trein te laat is",
		"ik het contract heb gemaild": "ik heb het contract gemaild",
	} {
		if got := direct(in); got != want {
			t.Errorf("%q becomes %q, want %q", in, got, want)
		}
	}
}

func TestNames(t *testing.T) {
	c := func(id, title string) *model.Chat {
		return &model.Chat{ID: id, Title: title, Kind: "dm", Network: "whatsapp"}
	}
	chats := []*model.Chat{c("1", "Jan de Vries"), c("2", "Jan Willem Bos"), c("3", "Sanne Verhoef"), c("4", "Michiel"), c("5", "Mama ❤️"), c("6", "Xander Kok")}
	for _, tc := range []struct{ said, who, text string }{
		{"Jan de Vries ik kom later", "Jan de Vries", "ik kom later"},
		{"Sanne dat ik er ben", "Sanne", "ik er ben"},
		{"mama: ik ben thuis", "mama", "ik ben thuis"},
		{"Sanne Verhoef", "Sanne Verhoef", ""},
	} {
		if who, text := split(chats, tc.said); who != tc.who || text != tc.text {
			t.Errorf("%q gives %q and %q", tc.said, who, text)
		}
	}
	for _, tc := range []struct {
		who, id string
		clear   bool
	}{{"Jan", "1", false}, {"Jan de Vries", "1", true}, {"Janwillem", "2", true}, {"Sannah", "3", true}, {"Michel", "4", true}, {"Mama", "5", true}, {"Sander Kok", "", false}} {
		found := find(chats, tc.who)
		if tc.id == "" {
			if len(found) > 0 {
				t.Errorf("%q finds %q", tc.who, found[0].chat.Title)
			}
			continue
		}
		if len(found) == 0 || found[0].chat.ID != tc.id || certain(found) != tc.clear {
			t.Errorf("%q finds %+v", tc.who, found)
		}
	}
}

func TestAloud(t *testing.T) {
	in := "## Klaar\n\n- De **knop** is groen, zie `src/app/knop.ts`\n- [PR](https://example.com/1)\n\n```go\nx := 1\n```\n| a | b |\n"
	if got, want := Dutch.aloud(in), "Klaar. De knop is groen, zie knop.ts. PR. (een stuk code)."; got != want {
		t.Errorf("got %q, want %q", got, want)
	}
	head, rest := cut("Een zin. Nog een zin. En de laatste zin.", 25)
	if head != "Een zin. Nog een zin." || rest != "En de laatste zin." {
		t.Errorf("cut gives %q and %q", head, rest)
	}
}

func TestSettings(t *testing.T) {
	c := defaults().Config
	bad := func(p Patch) {
		t.Helper()
		if _, err := c.apply(p); err == nil {
			t.Errorf("%+v is accepted", p)
		}
	}
	str := func(s string) *string { return &s }
	port := 80
	bad(Patch{Port: &port})
	bad(Patch{Address: str("http://example.com")})
	bad(Patch{Address: str("https://example.com/path")})
	bad(Patch{Address: str("https://user:pw@example.com")})
	bad(Patch{PushTopic: str("a b")})
	bad(Patch{Project: str("../x")})
	if got, err := c.apply(Patch{Address: str(" pc.example.ts.net/ ")}); err != nil || got.Address != "https://pc.example.ts.net" {
		t.Errorf("the address is %q, %v", got.Address, err)
	}
	if c.Phone || c.Agents || c.Push || c.AI || !c.Confirm {
		t.Error("something is on that has to be off at first")
	}
}
