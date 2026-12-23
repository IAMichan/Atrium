//go:build !windows

package handsfree

import "os/exec"

func hide(*exec.Cmd) {}
