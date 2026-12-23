//go:build !windows

package sync

import "errors"

// Only Windows has DPAPI. keep.go uses the keychain of the system instead.
const hasDPAPI = false

var errNoDPAPI = errors.New("only Windows has this")

func protect([]byte) ([]byte, error)   { return nil, errNoDPAPI }
func unprotect([]byte) ([]byte, error) { return nil, errNoDPAPI }
