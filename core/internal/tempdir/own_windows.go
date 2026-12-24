package tempdir

import "os"

// Everybody has temporary files of their own on Windows.
func ownOnly(os.FileInfo) bool { return true }
