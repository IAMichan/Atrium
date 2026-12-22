# Changelog

All notable changes to this project are documented here.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project aims to follow [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- Desktop app (Electron, React) and local core `atriumd` (Go, SQLite) with built-in connectors for WhatsApp, Telegram, Instagram, Messenger, Slack, LinkedIn, Google Messages, X and Bluesky. Not yet tested with real accounts on every network.
- Unified inbox, merged contacts, search, labels, snooze, reminders, scheduled send, polls, location and chat export.
- Documented local API ([docs/api.md](docs/api.md)).
- Optional end-to-end encrypted sync through a server you choose ([docs/sync.md](docs/sync.md)).
- Tests for the shared app logic (Vitest) and the core (Go).
- CI, release, CodeQL and Scorecard workflows, issue forms and a pull request template.

### Changed

- New logo: an arch that folds into a speech bubble. The default accent is teal instead of indigo, also for existing installs that still had the old default; indigo stays available in Appearance.

### Fixed

- Day labels after a system line in a chat, ordering of messages with the same timestamp, corrupted saved preferences crashing the app, and file names cut in the middle of an emoji.
