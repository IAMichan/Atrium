package main

import (
	"net"
	"net/http"
	"net/netip"
	"strings"
	gosync "sync"

	"golang.org/x/time/rate"
)

// callers limits how often one address may ask something of Atrium in the cloud, so that a stranger
// cannot keep everybody else from locking or unlocking their account.
type callers struct {
	mu  gosync.Mutex
	all map[string]*rate.Limiter
}

const (
	callsPerSecond = 5
	callsAtOnce    = 30
	maxCallers     = 20_000
)

func (c *callers) allow(who string) bool {
	c.mu.Lock()
	defer c.mu.Unlock()
	l := c.all[who]
	if l == nil {
		if c.all == nil {
			c.all = map[string]*rate.Limiter{}
		}
		if len(c.all) >= maxCallers {
			for k, old := range c.all {
				if old.Tokens() >= callsAtOnce { // quiet for a while: a new one is the same
					delete(c.all, k)
				}
			}
		}
		if len(c.all) >= maxCallers {
			who = "" // too many at once: the new ones share
		}
		if l = c.all[who]; l == nil {
			l = rate.NewLimiter(callsPerSecond, callsAtOnce)
			c.all[who] = l
		}
	}
	return l.Allow()
}

// callerOf is the address that a call came from. Behind a proxy that is the last address outside its
// own network in X-Forwarded-For: a proxy adds what it sees at the end, and what stands before that can
// be made up. Without a proxy in between the header counts for nothing.
func callerOf(r *http.Request) string {
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		host = r.RemoteAddr
	}
	at, err := netip.ParseAddr(host)
	if err != nil {
		return host
	}
	parts := strings.Split(strings.Join(r.Header.Values("X-Forwarded-For"), ","), ",")
	for i := len(parts) - 1; i >= 0 && inside(at); i-- {
		next, err := netip.ParseAddr(strings.TrimSpace(parts[i]))
		if err != nil {
			break
		}
		at = next
	}
	at = at.Unmap().WithZone("")
	if at.Is6() {
		if p, err := at.Prefix(64); err == nil { // one connection has all of these
			return p.String()
		}
	}
	return at.String()
}

var sharedNet = netip.MustParsePrefix("100.64.0.0/10")

func inside(ip netip.Addr) bool {
	ip = ip.Unmap()
	return ip.IsPrivate() || ip.IsLoopback() || ip.IsLinkLocalUnicast() || sharedNet.Contains(ip)
}
