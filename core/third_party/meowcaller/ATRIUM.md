# meowcaller in Atrium

This is [meowcaller](https://github.com/purpshell/meowcaller), the WhatsApp call protocol in pure
Go, at commit `59cb69003f2b08f104786cb2d36c94f59e792eaa` (8 December 2026). MIT, see `LICENSE`.

Changed here:

- It imports `go.mau.fi/whatsmeow` instead of the `hypermeow` fork, because the bridge library of
  Atrium has its own `whatsmeow` client and Go sees the two as different types.
- The examples, the tools for researchers, the tests and their recordings are left out.

To take a newer version: copy the Go files, replace the import paths, and run the tests of that
version against the versions in `core/go.mod` before leaving them out again.
