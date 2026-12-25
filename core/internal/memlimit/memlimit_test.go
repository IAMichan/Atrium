package memlimit

import (
	"math"
	"testing"
)

func TestShare(t *testing.T) {
	const mb = 1 << 20
	for name, c := range map[string]struct {
		total int64
		n     int
		own   int64
		want  int64
	}{
		"no limit at all":           {0, 25, math.MaxInt64, 0},
		"only a limit by hand":      {0, 25, 200 * mb, 200 * mb},
		"two in a small container":  {512 * mb, 2, math.MaxInt64, 160 * mb},
		"a limit by hand too large": {512 * mb, 2, 400 * mb, 160 * mb},
		"a limit by hand below it":  {512 * mb, 2, 128 * mb, 128 * mb},
		"too many to fit":           {512 * mb, 25, math.MaxInt64, least},
		"nobody may come":           {512 * mb, 0, math.MaxInt64, 320 * mb},
	} {
		if got := Share(c.total, c.n, c.own); got != c.want {
			t.Errorf("%s: %d MB, not %d", name, got/mb, c.want/mb)
		}
	}
}

func TestParse(t *testing.T) {
	for text, want := range map[string]int64{"536870912\n": 512 << 20, "max\n": 0, "9223372036854771712\n": 0, "": 0, "-1": 0} {
		if got := parse(text); got != want {
			t.Errorf("%q: %d, not %d", text, got, want)
		}
	}
}
