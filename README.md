<h1 align="center">Atrium</h1>

<p align="center"><strong>One desktop inbox for your chats on many networks, with the data on your own computer.</strong></p>

<p align="center">
  <a href="https://github.com/IAMichan/atrium/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/IAMichan/atrium/actions/workflows/ci.yml/badge.svg"></a>
  <a href="LICENSE"><img alt="License: AGPL-3.0" src="https://img.shields.io/badge/license-AGPL--3.0-blue.svg"></a>
</p>

<p align="center">
  <a href="https://github.com/IAMichan/atrium/releases"><img alt="Download for Mac (.dmg)" src="docs/images/download-mac.svg"></a>
  <a href="https://github.com/IAMichan/atrium/releases"><img alt="Download for Windows (.exe)" src="docs/images/download-windows.svg"></a>
  <a href="https://github.com/IAMichan/atrium/releases"><img alt="Download for Linux (.AppImage)" src="docs/images/download-linux.svg"></a>
</p>
<p align="center">
  <strong>Mac:</strong> Apple Silicon (M1 or newer), macOS 13 Ventura or newer · <a href="https://github.com/IAMichan/atrium/releases">.zip instead</a> · <a href="https://github.com/IAMichan/atrium/releases">Intel Mac</a><br>
  <strong>Windows:</strong> <a href="https://github.com/IAMichan/atrium/releases">.msi instead</a> · <a href="https://github.com/IAMichan/atrium/releases">portable</a> · <strong>Linux:</strong> <a href="https://github.com/IAMichan/atrium/releases">.deb instead</a><br>
  <a href="https://github.com/IAMichan/atrium/releases">SHA-256 checksums</a> · <a href="https://github.com/IAMichan/atrium/releases">all releases</a>
</p>

<p align="center">
  <img alt="Atrium inbox, dark theme" src="docs/images/inbox-dark.png" width="48%">
  <img alt="Atrium inbox, light theme" src="docs/images/inbox-light.png" width="48%">
</p>

> **Status: early.** Atrium has not yet been tested with real accounts on every network. Expect rough edges, and read the [risks](#risks) before you add an account.

## What it does

- **One inbox.** Chats from every connected network in one list, with tabs for unread, muted, low priority, requests and snoozed chats.
- **Merged contacts.** The same person on several networks can be shown as one contact.
- **Local data.** Messages, contacts and media are stored in a database and a folder on your computer. The app opens from that database and search runs locally.
- **No account needed.** Install it, add your chat accounts, done. Atrium has no telemetry.
- **Working tools.** Search, labels, snooze, reminders, scheduled send with undo, edit and delete, reactions, replies, polls, location, voice notes, export of a chat as text.
- **Keyboard first.** A command bar (`Ctrl+K`, `Cmd+K` on macOS) and shortcuts for the common actions.
- **Optional extras you control.** GIF search with your own GIPHY key, AI assistance through an OpenAI-compatible URL you set, and an optional end-to-end encrypted sync account through a server you choose ([docs/sync.md](docs/sync.md)). All three are off until you set them up.

## Networks

Atrium uses the open-source [mautrix](https://github.com/mautrix) bridgev2 connectors, running inside the core process without a Matrix homeserver.

| Network | Support | Login |
| --- | --- | --- |
| WhatsApp | Supported | QR code or phone number |
| Telegram | Supported | QR code or phone number, with your own `api_id` and `api_hash` |
| Instagram | Supported | Browser sign-in or username and password |
| Messenger | Supported | Facebook or Messenger sign-in page |
| Slack | Supported | Email code, or the workspace sign-in page |
| LinkedIn | Supported | Browser sign-in or username and password |
| Google Messages | Supported | QR code, or Google sign-in with emoji check |
| X | Supported | Browser sign-in or username and password |
| Bluesky | Supported | App password |
| Signal | Planned | |
| Discord | Planned | |

"Supported" means the connector is built in and the login flow is wired up. **Early: not yet tested with real accounts on every network.** What works differs per network; the app greys out actions a network does not support.

## How it differs

- Your data lives on your computer, not on a vendor's servers. Syncing between your own devices is optional, end-to-end encrypted, and goes through a server you pick.
- The whole stack is open source under the AGPL, including the sync server, so you can read it, build it and host it.
- There is no account requirement, no subscription and no limit on the number of connected accounts.
- The local API is documented ([docs/api.md](docs/api.md)), so you can script against your own inbox.
- The trade-off: you run unofficial clients yourself, and nobody keeps them working for you. See the risks.

## Install

There are only betas for now. The buttons at the top open the [releases page](https://github.com/IAMichan/atrium/releases); the newest beta is the first one there. Each release has a `SHA256SUMS` file and build provenance attestations. Builds are not signed by Apple or Microsoft yet, so your system warns you the first time: on Windows choose *More info*, then *Run anyway*; on a Mac open Atrium once, then choose *Open Anyway* under System Settings, Privacy & Security.

### Build from source

You need Go (the version in [core/go.mod](core/go.mod)) and Node.js 22 or newer. No C compiler is needed.

```sh
git clone https://github.com/IAMichan/atrium.git
cd atrium
```

Build the core, then the app:

```sh
# macOS and Linux
(cd core && CGO_ENABLED=0 go build -trimpath -o bin/atriumd ./cmd/atriumd)

# Windows (PowerShell)
cd core; $env:CGO_ENABLED = "0"; go build -trimpath -o bin/atriumd.exe ./cmd/atriumd; cd ..

cd app
npm ci
npm run dev        # start the app in development mode
npm run dist       # or build an installer for your system into app/release
```

With `make` (macOS, Linux, or Windows with make installed): `make dev` builds the core and starts the app, `make core` builds only the core, `make demo` runs the core with sample data, `make test` runs all tests. Run `make` for the list.

To try the UI without any network: `cd app && npm run dev:web` serves the interface in a browser against mock data.

## Privacy and security

- Chats, contacts and media stay on your device. Atrium has no telemetry. It asks GitHub for a new version now and then, without any id; you can turn that off in Settings, About.
- The core listens on `127.0.0.1` only and requires a random bearer token. Browser logins run in an isolated session that is discarded afterwards.
- Optional keys you enter (GIPHY, AI) are encrypted with your operating system keychain.
- The database is not encrypted at rest yet. Use full-disk encryption.

Details: [docs/privacy.md](docs/privacy.md), [SECURITY.md](SECURITY.md).

## Risks

Read this before you add an account.

- Atrium uses unofficial clients. That can violate a network's terms of service.
- Networks may rate-limit, restrict or ban accounts that use unofficial clients.
- Use it at your own risk, and start with an account you can afford to lose.
- Atrium is not affiliated with or endorsed by any network. Names and logos belong to their owners and are used only to show which network a chat is on.

## Documentation

[API](docs/api.md) | [Architecture](docs/architecture.md) | [Adding a network](docs/adding-a-network.md) | [Sync](docs/sync.md) | [Performance](docs/performance.md) | [Privacy](docs/privacy.md) | [FAQ](docs/faq.md) | [Roadmap](ROADMAP.md)

## Contributing

Contributions are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) and the [Code of Conduct](CODE_OF_CONDUCT.md).

## License and credits

Atrium is licensed under the [GNU AGPL v3.0 only](LICENSE). The bundled connectors are AGPL-3.0, which is why the whole project is. Third-party licences are listed in [NOTICE](NOTICE).

Atrium stands on the work of the mautrix project (bridgev2 and the network connectors), whatsmeow, and many other open-source libraries. Thank you.
