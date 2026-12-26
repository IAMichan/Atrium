package handsfree

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"time"
)

// Doors says how T3 Code on this computer can be reached.
type Doors struct {
	// Here is set when it is on this computer and running.
	Here bool `json:"here"`
	// Away is set when T3 Connect makes it reachable from elsewhere.
	Away bool `json:"away"`

	local, public string
}

// Doors reads what the server of T3 Code writes down about itself.
func (t *T3) Doors() Doors {
	var out Doors
	raw, err := os.ReadFile(filepath.Join(home(), "userdata", "server-runtime.json"))
	if err != nil || !t.Installed() {
		return out
	}
	var in struct {
		Origin string `json:"origin"`
		Tunnel *struct {
			Host        string `json:"hostname"`
			Unreachable bool   `json:"unreachable"`
		} `json:"connectTunnel"`
	}
	if json.Unmarshal(raw, &in) != nil || in.Origin == "" {
		return out
	}
	out.Here, out.local = true, in.Origin
	if in.Tunnel != nil && in.Tunnel.Host != "" && !in.Tunnel.Unreachable {
		out.Away, out.public = true, "https://"+in.Tunnel.Host
	}
	return out
}

// Pairing is what somebody needs to sign in to T3 Code once.
type Pairing struct {
	Address string `json:"address"`
	Code    string `json:"code"`
}

// Pair makes a code that works once, for five minutes. With read it is good for looking only, and
// with away the address is the one of T3 Connect.
func (t *T3) Pair(ctx context.Context, read, away bool) (*Pairing, error) {
	doors := t.Doors()
	out := &Pairing{Address: doors.local}
	if away {
		out.Address = doors.public
	}
	switch {
	case !doors.Here:
		return nil, errors.New("T3 Code is not open on this computer")
	case out.Address == "":
		return nil, errors.New("turn on T3 Connect in T3 Code first, so that Atrium can reach this computer from elsewhere")
	}
	args := []string{"auth", "pairing", "create", "--ttl", "5m", "--label", "Atrium", "--scope", "orchestration:read", "--json"}
	if !read {
		args = append(args, "--scope", "orchestration:operate")
	}
	ctx, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, t.find(), args...)
	hide(cmd)
	var stdout bytes.Buffer
	cmd.Stdout = &stdout
	var in struct {
		Credential string `json:"credential"`
	}
	// The output has a code in it, so it stays out of the error.
	if err := cmd.Run(); err != nil || json.Unmarshal(jsonIn(stdout.Bytes()), &in) != nil || in.Credential == "" {
		return nil, errors.New("T3 Code did not give a code. Make a pairing link in its settings instead")
	}
	out.Code = strings.TrimSpace(in.Credential)
	return out, nil
}

// jsonIn skips what a program says before its answer.
func jsonIn(b []byte) []byte {
	if i := bytes.IndexByte(b, '{'); i >= 0 {
		return b[i:]
	}
	return b
}
