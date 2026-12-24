# Instructions for AI agents

Setup, layout, standards and how to submit a change are in [CONTRIBUTING.md](CONTRIBUTING.md).

## Desktop and web stay the same

Atrium has a desktop app and a browser version ([docs/web.md](docs/web.md)). They must stay one to one: every change to the desktop app also goes to web, and every change to web also goes to the desktop app, in the same pull request. This counts for features, fixes, design, texts, settings and shortcuts.

- Both use the UI in `app/src/renderer/src`. Build it there once; do not make a second copy for one of them.
- Shared UI is not enough by itself. Something that uses `window.atrium` or `app/src/main` needs a way that works in the browser, and a new core route that the browser needs must be allowed in `core/internal/api/remote.go`.
- Use `isWebVersion` (`lib/web.ts`) only for how something works on that side, not to leave a feature out.
- Only differ when the browser or the operating system cannot do it, or when [docs/web.md](docs/web.md) limits it for security. Never open up such a limit just to make both the same. Name the difference and the reason in the pull request, and update `docs/web.md`.
- Check both before you finish: `npm run build` and `npm run build:web` in `app/`, and try the change in both where you can.
