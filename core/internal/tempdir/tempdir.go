// Package tempdir gives folders for copies of files of the person that nobody else can read or prepare.
package tempdir

import (
	"errors"
	"os"
	"path/filepath"
)

// Private gives the folder with this name among the temporary files. On a computer with several
// people everybody can make something there first: when it is not a folder of this person alone, a new
// one with another name comes in its place.
func Private(name string) (string, error) {
	dir := filepath.Join(os.TempDir(), name)
	err := os.Mkdir(dir, 0o700)
	if err == nil {
		return dir, nil
	}
	if errors.Is(err, os.ErrExist) {
		if info, err := os.Lstat(dir); err == nil && info.IsDir() && ownOnly(info) {
			return dir, nil
		}
	}
	return os.MkdirTemp("", name+"-")
}
