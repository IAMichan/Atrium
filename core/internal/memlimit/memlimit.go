// Package memlimit knows how much memory a program may use. Go only counts its own memory for
// GOMEMLIMIT. The databases have theirs next to it, so with little room they take less as well.
package memlimit

import (
	"math"
	"os"
	"runtime/debug"
	"strconv"
	"strings"
	"sync"
)

const (
	// low is the GOMEMLIMIT under which a program counts as one with little room.
	low = 512 << 20
	// least is what the core needs in any case. A lower limit makes it collect garbage all the time
	// and saves nothing.
	least = 96 << 20
)

// Low says whether this program was started with little room.
var Low = sync.OnceValue(func() bool { return debug.SetMemoryLimit(-1) < low })

// Container is the most memory this container may use, or 0 when there is no limit.
func Container() int64 {
	for _, file := range []string{"/sys/fs/cgroup/memory.max", "/sys/fs/cgroup/memory/memory.limit_in_bytes"} {
		if raw, err := os.ReadFile(file); err == nil { // #nosec G304 -- one of the two above
			return parse(string(raw))
		}
	}
	return 0
}

func parse(text string) int64 {
	n, err := strconv.ParseInt(strings.TrimSpace(text), 10, 64)
	if err != nil || n <= 0 || n > 1<<50 { // "max", or the huge number that means the same
		return 0
	}
	return n
}

// Share is the GOMEMLIMIT for each of n programs that together fit in total, next to the one that
// starts them. A third of each part is for what Go does not count: the databases, the libraries in
// other languages and the program itself. own is the limit this program has; the share is never
// more. It is 0 when nothing limits them.
func Share(total int64, n int, own int64) int64 {
	share := int64(math.MaxInt64)
	if total > 0 {
		const service = 32 << 20
		share = max((total-service)/int64(max(n, 1))*2/3, least)
	}
	if share = min(share, own); share == math.MaxInt64 {
		return 0
	}
	return share
}
