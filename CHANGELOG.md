# Changelog

All notable changes to this project are documented here.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project aims to follow [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- Desktop app (Electron, React) and local core `atriumd` (Go, SQLite) with built-in connectors for WhatsApp, Telegram, Instagram, Messenger, Slack, LinkedIn, Google Messages, X and Bluesky. Not yet tested with real accounts on every network.
- Unified inbox, merged contacts, search, labels, snooze, reminders, scheduled send, polls, location and chat export.
- Documented local API ([docs/api.md](docs/api.md)).
- Updating from inside the app: the Windows installer version, the Mac app and the Linux AppImage download a new version by themselves and install it with "Restart to update" or when you quit. The .msi, portable and .deb versions say that a version is available and open the download. Turn it off in Settings, About.
- "Get betas" in Settings, About. It is on when you installed a beta and stays on after an update to a stable version; turn it off to get stable versions only.
- Optional end-to-end encrypted sync through a server you choose ([docs/sync.md](docs/sync.md)).
- Tests for the shared app logic (Vitest) and the core (Go).
- CI, release, CodeQL and Scorecard workflows, issue forms and a pull request template.

### Changed

- New installers. The Windows wizard has one page with the choices, in the look of the app and in five languages; the Mac disk image shows where to drag Atrium.
- New logo: an arch that folds into a speech bubble. The default accent is teal instead of indigo, also for existing installs that still had the old default; indigo stays available in Appearance.
- Faster under load: no more hiccup when a notification sound plays, one message no longer renders the whole inbox, chats open and typing responds quicker, and the stored chats show without waiting for the networks to start ([docs/performance.md](docs/performance.md)).

### Fixed

- Day labels after a system line in a chat, ordering of messages with the same timestamp, corrupted saved preferences crashing the app, and file names cut in the middle of an emoji.
