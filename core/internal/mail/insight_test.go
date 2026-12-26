package mail

import (
	"fmt"
	"strings"
	"testing"

	"github.com/emersion/go-imap/v2"
)

func TestCodes(t *testing.T) {
	for _, c := range []struct{ subject, text, want string }{
		{"Your verification code", "Your code is\n\n482 913\n\nIt works for 10 minutes. Not you? Call 0800 1234.", "482913"},
		{"123456 is your Facebook confirmation code", "Hi, someone tried to log in on 12-03-2026.", "123456"},
		{"Je inlogcode", "Gebruik 7391 om in te loggen. Deze code is 5 minuten geldig.", "7391"},
		{"Uw beveiligingscode", "Uw eenmalige code: 884201.\nDeel deze met niemand. Klantnummer 20931.", "884201"},
		{"Sign in to Slack", "Your sign-in code: XK4-9QT", "XK4-9QT"},
		{"[GitHub] Please verify your device", "Verification code: 604418\n\nIf you did not try to sign in, see https://github.com/settings/123456", "604418"},
		{"Google", "G-552013 is your Google verification code.", "G-552013"},
		{"Bestätigungscode", "Ihr Bestätigungscode lautet 559120", "559120"},

		{"Welcome", "Your code: 4417", "4417"},
		{"Welcome", "4417 is your code", "4417"},

		{"Invoice 2026118", "Your invoice 2026118 of € 1250 is attached.", ""},
		{"20% off", "Use code SAVE20 at checkout. Order before 31-12-2026, or call 555 123 4567.", ""},
		{"Korting!", "Met kortingscode 12345 krijg je korting.", ""},
		{"Your parcel", "Postcode 3911 AB, track number 3SABCD123456. Your order code 998877.", ""},
		{"Meeting", "The door code changed, see you at 1400 in room 2031.", ""},
		{"Lunch", "Shall we meet in 2026? My number is 0612345678.", ""},
		{"Password changed", "Your password was changed on 2026-03-01 at 12:30.", ""},
	} {
		got := findCode(&Message{Subject: c.subject, Text: c.text})
		if c.want == "" && got != nil || c.want != "" && (got == nil || got.Text != c.want) {
			t.Errorf("%s: %+v, want %q", c.subject, got, c.want)
		}
	}
}

func TestTrackers(t *testing.T) {
	got := look(`<img src="https://shop.example/logo.png" width="200"><img src="https://u1.ct.sendgrid.net/wf/open?upn=x" width="1" height="1"><img src="https://shop.us1.list-manage.com/track/open.php?u=1" height="1" width="1">
		<img src="https://px.odd.example/a.gif" style="width:1px;height:1px;display:block"><img src="https://px.odd.example/b.gif" width=0 height=0><img src="cid:x" width=1 height=1><img src="https://cdn.sendgrid.net/photo.jpg" style="max-width: 100%">`).trackers()
	if fmt.Sprint(got) != "[{SendGrid u1.ct.sendgrid.net 1} {Mailchimp shop.us1.list-manage.com 1} {odd.example px.odd.example 2}]" {
		t.Errorf("%v", got)
	}
}

func TestLookalikes(t *testing.T) {
	c := inspector{people: []Known{{Address: Address{"Ann", "ann@bakkerij-jansen.nl"}, Sent: 2}, {Address: Address{"X", "x@stranger-shop.example"}, Received: 4}}}
	for host, want := range map[string]string{
		"paypa1.com": "paypal.com", "www.rnicrosoft.com": "microsoft.com", "xn--pypal-4ve.com": "paypal.com", "paypal.com.login.example": "paypal.com", "bakkerijjansen.nl": "bakkerij-jansen.nl",
		"bakkerij-janssen.nl": "", "belastingdiesnt.nl": "belastingdienst.nl", "xn--80ak6aa92e.com": "apple.com",
		"paypal.com": "", "mail.paypal.com": "", "paypal.nl": "", "bakkerij-jansen.nl": "", "example.com": "", "xn--mnchen-3ya.de": "", "bakery.example": "", "stranger-sh0p.example": "", "apply.com": "", "goggles.com": "",
	} {
		if got := c.lookalike(host); got != want {
			t.Errorf("%s: %q, want %q", host, got, want)
		}
	}
}

func htmlMail(headers, from, subject, body string) string {
	return headers + strings.Replace(plainMail(from, subject, body), "text/plain", "text/html", 1)
}

func TestWarnings(t *testing.T) {
	p := startProvider(t, modern...)
	auth := func(result, domain string) string {
		return "Authentication-Results: mx.home.example; dkim=" + result + " header.d=" + domain + "; dmarc=" + result + " header.from=" + domain + "\n"
	}
	const list = "List-Unsubscribe: <https://click.esp.example/u>\n"
	for i := range 6 {
		p.deliver(t, "INBOX", auth("pass", "bakery.example")+plainMail("Ann Baker <ann@bakery.example>", fmt.Sprint("Bread ", i), "x"))
		p.deliver(t, "INBOX", auth("pass", "t-online.de")+plainMail("Kim Berg <kim@t-online.de>", fmt.Sprint("Hello ", i), "x"))
	}
	p.deliver(t, "Sent", strings.Replace(plainMail(me, "Order", "x"), "To: "+me, "To: Ann Baker <ann@bakery.example>", 1), imap.FlagSeen)
	cases := []struct{ raw, want string }{
		// Ordinary mail.
		{htmlMail(auth("pass", "bakery.example"), "Ann Baker <ann@bakery.example>", "Plain", `See <a href="https://bakery.example/menu">www.bakery.example</a> and report.pdf`), ""},
		{htmlMail(auth("pass", "shop.example")+list+"Reply-To: hello@helpdesk.example\n", "Shop <news@shop.example>", "Newsletter", `<a href="https://click.esp.example/1">www.shop.example</a> <a href="https://click.esp.example/2">Sale</a> <a href="https://click.esp.example/3">www.partner.example</a> <a href="https://click.esp.example/4">Leave</a>`), ""},
		{htmlMail(list, "Paper <paper@news.example>", "Newsletter without a check", `<a href="https://news.us1.list-manage.com/track/click?u=1">www.news.example</a>`), ""},
		{htmlMail(auth("pass", "github.example"), "Ann Baker <notifications@github.example>", "Robot with a name", "x"), "first/info"},
		{htmlMail(auth("fail", "club.example")+"List-Id: <club.example>\n", "Member <m@club.example>", "A list breaks the check", "x"), ""},
		{htmlMail(auth("pass", "org.example"), "Kim <kim@org.example>", "Links", `<a href="https://org.example">here</a> <a href="https://nam01.safelinks.protection.outlook.com/?url=https%3A%2F%2Fwww.weather.example%2F">weather.example</a> <a href="https://docs.example">Node.js</a>`), "first/info"},
		{htmlMail(auth("pass", "site.example")+"Reply-To: visitor@gmail.com\n", "Site <wordpress@site.example>", "Contact form", "x"), "reply_to/info first/info"},
		// And what deserves a look.
		{htmlMail(auth("pass", "gmail.com"), "Ann Baker <ann.baker.1983@gmail.com>", "New address", "Can you pay this?"), "known_name/caution first/info"},
		{htmlMail(auth("pass", "t-online.de"), "Kim Berg <kim.berg.77@t-online.de>", "Everybody can have an address there", "x"), "known_name/caution first/info"},
		{htmlMail(auth("fail", "bank.example"), "Bank <info@bank.example>", "Account", `<a href="https://evil.example/login">https://www.bank.example/login</a>`), "sender_failed/caution link/caution first/info"},
		{htmlMail(list, "Bank <news@bank.example>", "Dressed as a newsletter", `<a href="https://evil.example/login">www.bank.example</a>`), "link/caution"},
		{htmlMail(auth("pass", "evil.example"), `"service@paypal.com" <x@evil.example>`, "Name", "x"), "name_address/caution first/info"},
		{htmlMail(auth("pass", "paypa1.com"), "PayPal <service@paypa1.com>", "Lookalike", "x"), "lookalike/caution first/info"},
		{htmlMail(auth("pass", "firm.example")+"Reply-To: ceo.firm@gmail.com\n", "The Boss <boss@firm.example>", "Quick question", "x"), "reply_to/caution first/info"},
	}
	for _, c := range cases {
		p.deliver(t, "INBOX", c.raw)
	}
	s := open(t, t.TempDir())
	p.add(t, s)
	eventually(t, "the mail", func() bool { return len(s.mustList(t, Query{})) == 12+len(cases) })
	if err := s.Refresh(t.Context(), Query{Role: RoleSent}); err != nil {
		t.Fatal(err)
	}
	s.people.list = nil
	list1 := s.mustList(t, Query{})
	for _, c := range cases {
		subject := strings.SplitN(strings.SplitN(c.raw, "Subject: ", 2)[1], "\n", 2)[0]
		for _, m := range list1 {
			if m.Subject != subject {
				continue
			}
			got, err := s.Insight(t.Context(), m.ID)
			if err != nil {
				t.Fatal(err)
			}
			var kinds []string
			for _, w := range got.Warnings {
				kinds = append(kinds, w.Kind+"/"+w.Level)
				if len(w.Text) < 20 || strings.Contains(w.Text, "%!") {
					t.Errorf("%s: %q", subject, w.Text)
				}
			}
			if strings.Join(kinds, " ") != c.want {
				t.Errorf("%s: %v, want %q\n%+v", subject, kinds, c.want, got.Warnings)
			}
		}
	}
}
