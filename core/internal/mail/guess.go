package mail

import (
	"context"
	"net"
	"strings"
	"time"
)

// Guess is what an email address says about the mailbox behind it.
type Guess struct {
	Provider string  `json:"provider"`
	IMAP     *Server `json:"imap,omitempty"`
	SMTP     *Server `json:"smtp,omitempty"`
}

func servers(in string, out string, port int, security string) Guess {
	return Guess{ProviderIMAP, &Server{in, 993, SecurityTLS}, &Server{out, port, security}}
}

// The providers people here use, that let other programs in with a password.
var knownDomains = map[string]Guess{
	"icloud.com":   servers("imap.mail.me.com", "smtp.mail.me.com", 587, SecuritySTARTTLS),
	"me.com":       servers("imap.mail.me.com", "smtp.mail.me.com", 587, SecuritySTARTTLS),
	"mac.com":      servers("imap.mail.me.com", "smtp.mail.me.com", 587, SecuritySTARTTLS),
	"yahoo.com":    servers("imap.mail.yahoo.com", "smtp.mail.yahoo.com", 465, SecurityTLS),
	"aol.com":      servers("imap.aol.com", "smtp.aol.com", 465, SecurityTLS),
	"gmx.net":      servers("imap.gmx.net", "mail.gmx.net", 465, SecurityTLS),
	"web.de":       servers("imap.web.de", "smtp.web.de", 587, SecuritySTARTTLS),
	"fastmail.com": servers("imap.fastmail.com", "smtp.fastmail.com", 465, SecurityTLS),
}

// canSignIn says whether people can sign in at Microsoft with their browser.
func (s *Service) canSignIn(ctx context.Context) bool {
	app, err := s.MicrosoftApp(ctx)
	return err == nil && app.ClientID != "" && !s.demo
}

// Guess looks at the address, and then asks the DNS who handles mail for its domain. The address
// itself is sent nowhere.
func (s *Service) Guess(ctx context.Context, email string) (*Guess, error) {
	email, err := cleanAddress(email)
	if err != nil {
		return nil, err
	}
	domain := strings.ToLower(email[strings.LastIndexByte(email, '@')+1:])
	switch domain {
	case "gmail.com", "googlemail.com":
		return &Guess{Provider: ProviderGmail}, nil
	case "outlook.com", "hotmail.com", "live.com", "live.nl", "hotmail.nl", "outlook.nl", "msn.com":
		if s.canSignIn(ctx) {
			return &Guess{Provider: ProviderMicrosoft}, nil
		}
		return &Guess{Provider: ProviderOutlookLive}, nil
	}
	if g, ok := knownDomains[domain]; ok {
		return &g, nil
	}
	if s.demo {
		return &Guess{Provider: ProviderIMAP}, nil
	}
	ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	mx, _ := net.DefaultResolver.LookupMX(ctx, domain)
	for _, r := range mx {
		switch host := strings.ToLower(strings.TrimSuffix(r.Host, ".")); {
		case strings.HasSuffix(host, ".google.com"), strings.HasSuffix(host, ".googlemail.com"):
			return &Guess{Provider: ProviderGmail}, nil
		case strings.HasSuffix(host, ".mail.protection.outlook.com"), strings.HasSuffix(host, ".mx.microsoft"):
			if s.canSignIn(ctx) {
				return &Guess{Provider: ProviderMicrosoft}, nil
			}
			return &Guess{Provider: ProviderOutlook}, nil
		}
	}
	g := &Guess{Provider: ProviderIMAP}
	if _, srv, err := net.DefaultResolver.LookupSRV(ctx, "imaps", "tcp", domain); err == nil && len(srv) > 0 && srv[0].Target != "." {
		g.IMAP = &Server{strings.TrimSuffix(srv[0].Target, "."), int(srv[0].Port), SecurityTLS}
	}
	if _, srv, err := net.DefaultResolver.LookupSRV(ctx, "submissions", "tcp", domain); err == nil && len(srv) > 0 && srv[0].Target != "." {
		g.SMTP = &Server{strings.TrimSuffix(srv[0].Target, "."), int(srv[0].Port), SecurityTLS}
	} else if _, srv, err = net.DefaultResolver.LookupSRV(ctx, "submission", "tcp", domain); err == nil && len(srv) > 0 && srv[0].Target != "." {
		g.SMTP = &Server{strings.TrimSuffix(srv[0].Target, "."), int(srv[0].Port), SecuritySTARTTLS}
	}
	return g, nil
}
