package mail

import (
	"context"
	"crypto/tls"
	"errors"
	"net"
	"time"

	"github.com/emersion/go-imap/v2"
	"github.com/emersion/go-imap/v2/imapclient"
	"github.com/emersion/go-sasl"
	"github.com/emersion/go-smtp"
	"golang.org/x/net/proxy"
)

const dialTimeout = 20 * time.Second

// dial opens a connection, through the SOCKS proxy from the settings when there is one.
func dial(ctx context.Context, s *Server) (net.Conn, error) {
	ctx, cancel := context.WithTimeout(ctx, dialTimeout)
	defer cancel()
	return proxy.Dial(ctx, "tcp", s.addr())
}

func tlsConfig(s *Server, protocol string) *tls.Config {
	return &tls.Config{ServerName: s.Host, NextProtos: []string{protocol}, MinVersion: tls.VersionTLS12, RootCAs: testRoots}
}

// secure does the TLS handshake with a deadline, so a silent server cannot hold it up.
func secure(ctx context.Context, conn net.Conn, s *Server, protocol string) (net.Conn, error) {
	ctx, cancel := context.WithTimeout(ctx, dialTimeout)
	defer cancel()
	c := tls.Client(conn, tlsConfig(s, protocol))
	if err := c.HandshakeContext(ctx); err != nil {
		_ = conn.Close()
		return nil, err
	}
	return c, nil
}

// guarded runs fn and closes the connection when it takes too long; the libraries have no context.
func guarded(ctx context.Context, limit time.Duration, stop func() error, fn func() error) error {
	ctx, cancel := context.WithTimeout(ctx, limit)
	defer cancel()
	halt := context.AfterFunc(ctx, func() { _ = stop() })
	err := fn()
	if !halt() && err != nil {
		return errors.Join(ctx.Err(), err)
	}
	return err
}

func dialIMAP(ctx context.Context, m *Mailbox, password string, options *imapclient.Options) (*imapclient.Client, error) {
	conn, err := dial(ctx, m.IMAP)
	if err != nil {
		return nil, err
	}
	var c *imapclient.Client
	err = guarded(ctx, 2*dialTimeout, conn.Close, func() error {
		switch m.IMAP.Security {
		case SecurityTLS:
			sc, err := secure(ctx, conn, m.IMAP, "imap")
			if err != nil {
				return err
			}
			c = imapclient.New(sc, options)
		case SecuritySTARTTLS:
			o := *options
			o.TLSConfig = tlsConfig(m.IMAP, "imap")
			if c, err = imapclient.NewStartTLS(conn, &o); err != nil {
				return err
			}
		default:
			c = imapclient.New(conn, options)
		}
		if err := c.WaitGreeting(); err != nil {
			return err
		}
		if m.Provider == ProviderMicrosoft {
			return refusedLogin(c.Authenticate(xoauth2{m.Username, password}))
		}
		return login(c, m.Username, password)
	})
	if err != nil {
		if c != nil {
			_ = c.Close()
		}
		_ = conn.Close()
		return nil, err
	}
	return c, nil
}

func login(c *imapclient.Client, username, password string) error {
	var err error
	caps := c.Caps()
	if caps.Has(imap.CapLoginDisabled) && !caps.Has(imap.AuthCap(sasl.Plain)) {
		// Sending the password anyway would only show it to whoever listens.
		return errors.New("the mail server only takes a password over an encrypted connection; choose TLS or STARTTLS")
	}
	if caps.Has(imap.AuthCap(sasl.Plain)) {
		err = c.Authenticate(sasl.NewPlainClient("", username, password))
	} else {
		err = c.Login(username, password).Wait()
	}
	return refusedLogin(err)
}

// refusedLogin tells a wrong password from a server that has a problem.
func refusedLogin(err error) error {
	var refused *imap.Error
	if errors.As(err, &refused) {
		// A server that is busy or being repaired says so with another code: that is no wrong password.
		switch refused.Code {
		case imap.ResponseCodeUnavailable, imap.ResponseCodeServerBug, imap.ResponseCodeLimit, imap.ResponseCodeInUse, imap.ResponseCodeContactAdmin, imap.ResponseCodePrivacyRequired:
			return err
		}
		return ErrPassword
	}
	return err
}

func dialSMTP(ctx context.Context, m *Mailbox, password string) (*smtp.Client, error) {
	conn, err := dial(ctx, m.SMTP)
	if err != nil {
		return nil, err
	}
	var c *smtp.Client
	err = guarded(ctx, 2*dialTimeout, conn.Close, func() error {
		switch m.SMTP.Security {
		case SecurityTLS:
			sc, err := secure(ctx, conn, m.SMTP, "smtp")
			if err != nil {
				return err
			}
			c = smtp.NewClient(sc)
		case SecuritySTARTTLS:
			if c, err = smtp.NewClientStartTLS(conn, tlsConfig(m.SMTP, "smtp")); err != nil {
				return err
			}
		default:
			c = smtp.NewClient(conn)
		}
		if m.Provider == ProviderMicrosoft {
			err := c.Auth(xoauth2{m.Username, password})
			var refused *smtp.SMTPError
			if errors.As(err, &refused) && refused.Code >= 500 {
				return ErrPassword
			}
			return err
		}
		if ok, _ := c.Extension("AUTH"); !ok {
			if m.SMTP.Security == SecurityNone {
				return nil // a relay on this computer
			}
			return errors.New("the mail server for sending does not let anyone sign in there")
		}
		auth := sasl.NewPlainClient("", m.Username, password)
		if !c.SupportsAuth(sasl.Plain) && c.SupportsAuth(sasl.Login) {
			auth = sasl.NewLoginClient(m.Username, password)
		}
		err := c.Auth(auth)
		var refused *smtp.SMTPError
		if errors.As(err, &refused) && refused.Code >= 500 {
			return ErrPassword
		}
		return err
	})
	if err != nil {
		_ = conn.Close()
		return nil, err
	}
	return c, nil
}
