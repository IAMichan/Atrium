# Atrium in the browser

Sign in to your Atrium account in a browser and use your chats there: read, answer, search,
send files, labels, reminders and the rest of the inbox.

Your messages stay where they are, on your own computer. The browser does not get a copy from a
server. It talks to the Atrium app on your computer, through the [sync server](sync.md), over a
connection that is encrypted from the browser to the computer. So **that computer has to be on,
with Atrium running**.

## Turning it on

1. In the Atrium app on your computer, sign in under Settings, Account and sync.
2. Turn on **Open this computer elsewhere**. It is off until you do.
3. Open the address of your sync server in a browser and sign in to the same account.

With more than one computer switched on you choose which one to open. The same page of the
settings shows how many browsers are connected right now.

A browser stays signed in until you close the tab, or longer if you tick **Stay signed in**. It
is in the list of your computers in the app, where you can sign it out. That also ends its
connection. A closed tab stays in that list until you sign it out, there or in the browser.
Turning the switch off ends every connection at once.

## What a browser cannot do

These only work in the app on the computer, and the computer refuses them when a browser asks:

- connecting, signing in to or removing networks, and importing accounts
- AI agents, backups and cleaning up files
- everything about the Atrium account itself: password, recovery key, other computers, deleting it

There are no notifications in the browser, and an account is made in the app, not here.

## On your other computers

The Atrium app on another computer can show the same accounts and chats too, over the same sealed
connection. Nothing is connected twice and the sync server cannot read any of it.

1. On the computer with your networks, turn on **Open this computer elsewhere**.
2. On the other one, sign in to the same account and go to Settings, Account and sync, **Which chats
   this app shows**. Choose the first computer.

What you read, send, pin or archive is then the same on both, because there is one Atrium that does
it. The first computer has to be on, with Atrium running. While it is off the other one shows no
chats. Choose **This computer** to go back. Networks are connected and removed on the computer
itself. Mail and AI agents stay with each computer.

## On a phone

It is the same interface as the desktop app, and both adapt to the width they get. On a phone, or
in a narrow window, you see one thing at a time: the list, one chat, or a page. The networks are in
a bar along the bottom. The Back button or gesture of the phone goes back a step inside Atrium. Hold
a chat or message for its menu. Enter starts a new line there; the button sends.

An [always-on Atrium](always-on.md) on a server of your own, or
[Atrium in the cloud](cloud.md) where the sync server offers it, replaces the computer: then nothing
has to be on at home, and networks can be connected from the browser.

## How it works

```
browser  <== sealed ==>  sync server  <== sealed ==>  atriumd on your computer
```

- The computer keeps one WebSocket open to the server (`/v1/relay/host`). It never listens for
  connections from outside, so nothing has to be opened in a router or firewall.
- A signed-in browser asks for a ticket that works once (`/v1/relay/ticket`) and opens
  `/v1/relay/client`. The server tells the computer, which answers with a second WebSocket for that
  browser (`/v1/relay/accept/{id}`). From then on the server only copies bytes between the two.
- The two agree on fresh keys with X25519 for every connection. The exchange is confirmed with a
  key made from the data key of the account, which the server does not have. A server that puts
  itself in between fails that check. Messages are sealed with XChaCha20-Poly1305 and numbered, so
  they cannot be changed, repeated or reordered without the connection ending.
- Inside go requests and events of the [local API](api.md). Which routes a browser may use is a
  list in `core/internal/api/remote.go`; a route that is not in it is refused with
  `403 only_on_computer`.
- Photos and videos go through a service worker (`app/src/renderer/web-public/sw.js`) that asks
  the page for them, so they use the same sealed connection.

The code: `core/internal/webaccess` (computer), `core/internal/syncserver/relay.go` (server),
`core/internal/sync/crypt/channel.go` and `app/src/renderer/src/web` (browser).

## What you trust

The server cannot read what passes through. It does see that a browser and a computer of your
account are connected, when, from which addresses and how much they send.

One thing is different from the app. **The page itself comes from the sync server.** Whoever runs
that server, or breaks into it, could serve a changed page that reads your password, your recovery
key or your chats while you use it. End-to-end encryption in a web page cannot prevent that. The
app does not load code from the server, so it does not have this weakness. Only sign in through a
server whose owner you trust, or use the app.

While you are signed in, the browser keeps the session and the key of your account in its storage:
for the tab, or until you sign out if you ticked **Stay signed in**. Anyone who can use that browser
profile can read your chats. Do not sign in on a computer that is not yours.

## Running it on your own server

The sync server serves the page when `ATRIUM_SYNC_WEB` names the folder with the built app. The
image with both in it, from the root of the repository:

```sh
docker build -t atrium-sync .
```

Without Docker:

```sh
cd app && npm ci && npm run build:web     # makes app/out-web
cd ../core && go build -o atrium-sync ./cmd/atrium-sync
ATRIUM_SYNC_WEB=../app/out-web ./atrium-sync
```

The page has to be on the address of the server itself, over https (or on `localhost`): browsers
allow neither the encryption nor the service worker without it. A proxy in front has to let
WebSockets through. Caddy does so by itself; nginx needs the `Upgrade` and `Connection` headers and
a `proxy_read_timeout` above 60 seconds.
