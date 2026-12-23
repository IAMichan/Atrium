//go:debug x509usefallbackroots=1

package sync_test

import (
	"context"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/tls"
	"crypto/x509"
	"encoding/binary"
	"fmt"
	"io"
	"log"
	"math/big"
	"net"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/emersion/go-imap/v2"
	"github.com/emersion/go-imap/v2/imapserver"
	"github.com/emersion/go-imap/v2/imapserver/imapmemserver"
	"github.com/emersion/go-sasl"
	"github.com/emersion/go-smtp"
	"github.com/rs/zerolog"
	"github.com/zalando/go-keyring"

	boxes "github.com/IAMichan/atrium/core/internal/mail"
	async "github.com/IAMichan/atrium/core/internal/sync"
	"github.com/IAMichan/atrium/core/internal/sync/crypt"
)

// The mail servers of these tests have real names, such as imap.gmail.com, and real TLS. A SOCKS
// proxy inside the test takes every connection the mail code makes: a name that a test did not
// make goes nowhere, so nothing can reach the internet.

var world = struct {
	mu    sync.Mutex
	hosts map[string]string // name:port -> address here
	cert  tls.Certificate
}{hosts: map[string]string{}}

func init() {
	keyring.MockInit()
	key, _ := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	c := &x509.Certificate{
		SerialNumber: big.NewInt(1), NotBefore: time.Now().Add(-time.Hour), NotAfter: time.Now().Add(24 * time.Hour),
		DNSNames: []string{"*.example.com", "*.example.net", "*.gmail.com"}, IsCA: true, BasicConstraintsValid: true,
	}
	der, err := x509.CreateCertificate(rand.Reader, c, c, &key.PublicKey, key)
	if err != nil {
		panic(err)
	}
	parsed, _ := x509.ParseCertificate(der)
	pool := x509.NewCertPool()
	pool.AddCert(parsed)
	x509.SetFallbackRoots(pool)
	world.cert = tls.Certificate{Certificate: [][]byte{der}, PrivateKey: key}

	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		panic(err)
	}
	_ = os.Setenv("ALL_PROXY", "socks5://"+ln.Addr().String())
	_ = os.Setenv("NO_PROXY", "")
	_ = os.Setenv("no_proxy", "")
	go func() {
		for {
			c, err := ln.Accept()
			if err != nil {
				return
			}
			go socks(c)
		}
	}()
}

// socks is just enough of a SOCKS5 server.
func socks(c net.Conn) {
	defer func() { _ = c.Close() }()
	b := make([]byte, 300)
	read := func(n int) []byte { _, _ = io.ReadFull(c, b[:n]); return b[:n] }
	read(int(read(2)[1]))
	_, _ = c.Write([]byte{5, 0})
	if read(4)[3] != 3 {
		return // an address instead of a name: not one of ours
	}
	host := string(read(int(read(1)[0])))
	port := binary.BigEndian.Uint16(read(2))
	world.mu.Lock()
	to := world.hosts[fmt.Sprintf("%s:%d", host, port)]
	world.mu.Unlock()
	out, err := net.Dial("tcp", to)
	if to == "" || err != nil {
		_, _ = c.Write([]byte{5, 5, 0, 1, 0, 0, 0, 0, 0, 0})
		return
	}
	defer func() { _ = out.Close() }()
	_, _ = c.Write([]byte{5, 0, 0, 1, 0, 0, 0, 0, 0, 0})
	go func() { _, _ = io.Copy(out, c); _ = out.Close() }()
	_, _ = io.Copy(c, out)
}

// mailHost is a mail server that writes down every password it is shown.
type mailHost struct {
	mem *imapmemserver.Server

	mu       sync.Mutex
	password string
	tries    []string
}

func (h *mailHost) check(user, pass string) bool {
	h.mu.Lock()
	defer h.mu.Unlock()
	h.tries = append(h.tries, user+":"+pass)
	return pass == h.password
}

func (h *mailHost) setPassword(p string) { h.mu.Lock(); h.password = p; h.mu.Unlock() }

// shown says whether the server ever saw this password.
func (h *mailHost) shown(pass string) bool {
	h.mu.Lock()
	defer h.mu.Unlock()
	return slices.ContainsFunc(h.tries, func(s string) bool { return strings.HasSuffix(s, ":"+pass) })
}

type imapSession struct {
	imapserver.Session
	h *mailHost
}

func (s *imapSession) Login(user, pass string) error {
	if !s.h.check(user, pass) {
		return imapserver.ErrAuthFailed
	}
	return s.Session.Login("all", "all")
}

type smtpSession struct{ h *mailHost }

func (s *smtpSession) AuthMechanisms() []string { return []string{sasl.Plain} }
func (s *smtpSession) Auth(string) (sasl.Server, error) {
	return sasl.NewPlainServer(func(_, user, pass string) error {
		if !s.h.check(user, pass) {
			return smtp.ErrAuthFailed
		}
		return nil
	}), nil
}
func (*smtpSession) Mail(string, *smtp.MailOptions) error { return nil }
func (*smtpSession) Rcpt(string, *smtp.RcptOptions) error { return nil }
func (*smtpSession) Data(r io.Reader) error               { _, err := io.Copy(io.Discard, r); return err }
func (*smtpSession) Reset()                               {}
func (*smtpSession) Logout() error                        { return nil }

// startMail puts a mail server at these names, for IMAP and SMTP.
func startMail(t *testing.T, password string, names ...string) *mailHost {
	t.Helper()
	h := &mailHost{mem: imapmemserver.New(), password: password}
	user := imapmemserver.NewUser("all", "all")
	_ = user.Create("INBOX", nil)
	h.mem.AddUser(user)
	quiet := log.New(io.Discard, "", 0)
	in := imapserver.New(&imapserver.Options{
		NewSession: func(*imapserver.Conn) (imapserver.Session, *imapserver.GreetingData, error) {
			return &imapSession{h.mem.NewSession(), h}, nil, nil
		},
		Caps: imap.CapSet{imap.CapIMAP4rev1: {}}, Logger: quiet,
	})
	out := smtp.NewServer(smtp.BackendFunc(func(*smtp.Conn) (smtp.Session, error) { return &smtpSession{h}, nil }))
	out.ErrorLog = quiet
	conf := &tls.Config{Certificates: []tls.Certificate{world.cert}}
	listen := func(port int) net.Listener {
		ln, err := tls.Listen("tcp", "127.0.0.1:0", conf)
		if err != nil {
			t.Fatal(err)
		}
		world.mu.Lock()
		defer world.mu.Unlock()
		for _, n := range names {
			world.hosts[fmt.Sprintf("%s:%d", n, port)] = ln.Addr().String()
		}
		return ln
	}
	li, lo := listen(993), listen(465)
	go func() { _ = in.Serve(li) }()
	go func() { _ = out.Serve(lo) }()
	t.Cleanup(func() {
		_ = in.Close()
		_ = out.Close()
		world.mu.Lock()
		defer world.mu.Unlock()
		for _, n := range names {
			delete(world.hosts, n+":993")
			delete(world.hosts, n+":465")
		}
	})
	return h
}

// computer is a device with mail.
type computer struct {
	*device
	mail *boxes.Service
	ctx  context.Context
}

func newComputer(t *testing.T, name string) *computer {
	t.Helper()
	return withMail(t, newDevice(t, name))
}

// withMail gives a device mail: what an update of an older Atrium does.
func withMail(t *testing.T, d *device) *computer {
	t.Helper()
	ctx, cancel := context.WithCancel(context.Background())
	c := &computer{device: d, ctx: ctx}
	t.Cleanup(cancel)
	c.openMail(filepath.Join(d.dir, "mail"))
	c.restart()
	return c
}

func (c *computer) openMail(dir string) {
	c.t.Helper()
	if err := os.MkdirAll(dir, 0o700); err != nil {
		c.t.Fatal(err)
	}
	s, err := boxes.Open(c.ctx, boxes.Options{Log: zerolog.Nop(), Hub: c.hub, Dir: dir})
	if err != nil {
		c.t.Fatal(err)
	}
	if err = s.Start(c.ctx); err != nil {
		c.t.Fatal(err)
	}
	c.t.Cleanup(func() { _ = s.Close() })
	c.mail = s
}

// restart opens the sync again, as a new start of Atrium does.
func (c *computer) restart() {
	c.t.Helper()
	_ = c.eng.Close()
	kdf := crypt.TestKDF()
	eng, err := async.New(async.Options{
		Log: zerolog.Nop(), Store: c.st, Mail: c.mail, Hub: c.hub, Dir: filepath.Join(c.dir, "sync"),
		DeviceName: c.name, Platform: "test", KDF: &kdf, Debounce: 10 * time.Millisecond,
		Now: func() time.Time { return time.UnixMilli(c.now.Add(1)) },
	})
	if err != nil {
		c.t.Fatal(err)
	}
	c.t.Cleanup(func() { _ = eng.Close() })
	c.eng = eng
}

func (c *computer) add(n boxes.New) boxes.Mailbox {
	c.t.Helper()
	m, err := c.mail.Add(c.ctx, n)
	if err != nil {
		c.t.Fatalf("%s: add %s: %v", c.name, n.Email, err)
	}
	return *m
}

func (c *computer) boxes() []boxes.Mailbox {
	c.t.Helper()
	list, err := c.mail.Mailboxes(c.ctx)
	if err != nil {
		c.t.Fatal(err)
	}
	return list
}

func (c *computer) names() string {
	var out []string
	for _, m := range c.boxes() {
		out = append(out, m.Name)
	}
	return strings.Join(out, ",")
}

func (c *computer) box(email string) boxes.Mailbox {
	c.t.Helper()
	for _, m := range c.boxes() {
		if strings.EqualFold(m.Email, email) {
			return m
		}
	}
	c.t.Fatalf("%s has no mailbox %s", c.name, email)
	return boxes.Mailbox{}
}

func (c *computer) update(email string, p boxes.Patch) {
	c.t.Helper()
	if _, err := c.mail.Update(c.ctx, c.box(email).ID, p); err != nil {
		c.t.Fatal(err)
	}
}

func (c *computer) becomes(email, state string) {
	c.t.Helper()
	var m boxes.Mailbox
	for end := time.Now().Add(15 * time.Second); time.Now().Before(end); time.Sleep(10 * time.Millisecond) {
		if m = c.box(email); m.State == state {
			return
		}
	}
	c.t.Fatalf("%s: %s is %s (%s), not %s", c.name, email, m.State, m.Error, state)
}

func (c *computer) password(email string) string {
	c.t.Helper()
	p, err := c.mail.Password(c.ctx, c.box(email).ID)
	if err != nil {
		c.t.Fatal(err)
	}
	return p
}

func imapBox(email, name, password, host string) boxes.New {
	return boxes.New{
		Provider: boxes.ProviderIMAP, Email: email, Name: name, Password: password,
		IMAP: &boxes.Server{Host: host, Port: 993, Security: boxes.SecurityTLS}, SMTP: &boxes.Server{Host: host, Port: 465, Security: boxes.SecurityTLS},
	}
}

// pair signs two computers in to one new account.
func pair(t *testing.T, a, b *computer) *env {
	t.Helper()
	e := newServer(t, nil)
	signUp(t, e, a.device)
	a.sync()
	signIn(t, e, b.device, pass1)
	settle(a.device, b.device)
	return e
}
