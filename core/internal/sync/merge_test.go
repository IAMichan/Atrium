package sync

import (
	"encoding/json"
	"math/rand"
	"strconv"
	"testing"

	"github.com/IAMichan/atrium/core/internal/sync/merge"
)

// The engine merges in its own record, because that holds more. It has to give what merge.Merge
// gives, whose rules have tests of their own.
func TestMergeInGivesTheSameAsMerge(t *testing.T) {
	rng := rand.New(rand.NewSource(1)) //nolint:gosec // only has to be the same every time
	stamp := func() merge.Stamp {
		return merge.Stamp{Wall: int64(rng.Intn(5)), Counter: uint32(rng.Intn(2)), Device: string(rune('a' + rng.Intn(3)))} //nolint:gosec // small numbers
	}
	for n := range 2000 {
		mine, theirs := &rec{Type: "t", Key: "k", Fields: map[string]field{}}, merge.New("t", "k")
		for i := range 4 {
			mine.Fields[string(rune('a'+rng.Intn(4)))] = field{V: json.RawMessage(strconv.Itoa(i)), H: stamp()}
			theirs.Set(string(rune('a'+rng.Intn(4))), json.RawMessage(strconv.Itoa(10+i)), stamp())
		}
		if rng.Intn(3) == 0 {
			s := stamp()
			mine.Del = &s
		}
		if rng.Intn(3) == 0 {
			theirs.Delete(stamp())
		}
		want := merge.Merge(mine.wire(), theirs)
		if mine.mergeIn(theirs); !merge.Equal(mine.wire(), want) {
			t.Fatalf("round %d: %s, want %s", n, mine.wire().Canonical(), want.Canonical())
		}
	}
}
