# Mail

Atrium shows your mail next to your chats. There are two kinds of mailbox, and you can mix as many of both as you like (up to 50).

| | Gmail and IMAP | Web mailbox |
| --- | --- | --- |
| For | Gmail, iCloud, Fastmail, your own domain | Outlook for work or school, outlook.com, Gmail on the web, your own Exchange server |
| Sign in | App password or password | On the page of the provider, as in a browser |
| Where you read | In Atrium, with one inbox for all mailboxes | In the web page of that mailbox, inside Atrium |
| Search over all mailboxes, offline | Yes | No |

## Outlook without an app registration

Many organisations do not let people connect mail programs: IMAP is off and an administrator has to approve every app. A web mailbox does not need any of that. It is Outlook on the web itself, in a page with its own cookies, and you sign in at Microsoft with everything your organisation asks for, such as a code on your phone.

- **Ten mailboxes, ten sign-ins.** Every mailbox has a session of its own, so accounts of different organisations do not get in each other's way.
- **Shared mailboxes.** A shared mailbox can use the sign-in of the mailbox that has access to it. Then you sign in once.
- **Light.** Only the pages you used last stay in memory (two, unless you change it). The others sleep and Atrium looks one by one whether there is new mail.
- **The rules of your organisation still count.** If it only lets managed computers in, or asks you to sign in every day, that is also so in Atrium. Atrium does not go around that.

Agents and the command line work in web mailboxes too, by doing in the page what you would do there. That is slower than IMAP, needs Atrium to be open, and can break for a while when Microsoft or Google change their page. If your organisation has rules for automatic tools or AI, they apply here as well.

## Gmail

1. Turn on 2-step verification in your Google account.
2. Make an app password on [myaccount.google.com/apppasswords](https://myaccount.google.com/apppasswords).
3. Paste its 16 letters in Atrium.

Some schools and companies turn app passwords off. Use **Gmail on the web** there.

## Good to know

- Deleting moves to the trash. Atrium never removes mail for good.
- Removing a mailbox from Atrium changes nothing on the server.
- Mail is shown without scripts, and pictures from the internet wait until you click.
- Passwords are in the keychain of your system. On Linux that is the Secret Service (GNOME Keyring, KWallet, KeePassXC). Without one, the password is in a file that only your user can read, and Atrium says so.
- A SOCKS proxy from the settings also works for Gmail and IMAP. An HTTP proxy only works for web mailboxes: with one, Gmail and IMAP connect directly.
- After your computer slept, mailboxes connect again by themselves.

What is stored where is in [privacy.md](privacy.md), what agents may do in [ai-agents.md](ai-agents.md).
