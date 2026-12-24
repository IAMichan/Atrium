package mail

import (
	"strings"
	"testing"
)

func TestPicturesOfTheOwnNetworkAreLeftOut(t *testing.T) {
	for address, inside := range map[string]bool{
		"https://img.example.com/a.png": false, "//cdn.example.com/a.png": false, "http://93.184.216.34/a.png": false,
		"http://192.168.1.1/reboot": true, "http://127.0.0.1:8080/x": true, "http://[::1]/x": true, "http://[fd00::1]/x": true,
		"//10.0.0.1/a": true, "http://localhost/a": true, "http://printer.local/a": true, "http://router/a": true,
		"http://127.1/a": true, "http://0x7f000001/a": true, "http://2130706433/a": true, "http://169.254.169.254/latest": true,
	} {
		if got := insideURL(address); got != inside {
			t.Errorf("%s: %v", address, got)
		}
		c := &cleaner{}
		if got := c.picture(address); (got == "") != inside || c.remote == inside {
			t.Errorf("%s: %q %v", address, got, c.remote)
		}
	}
}

func TestAMailServerOfSomebodyElse(t *testing.T) {
	for _, c := range [][3]string{
		{"example.co.uk", "imap.example.co.uk", ""}, {"mail.example.com", "imap.example.com", ""},
		{"example.com", "imap.evil.net", "imap.evil.net"}, {"example.com", "example.com.evil.net", "example.com.evil.net"},
	} {
		if got := elsewhere(c[0], strings.ToUpper(c[1])); got != c[2] {
			t.Errorf("%v: %q", c, got)
		}
	}
}
