// Writes the text of a release: download buttons, other formats, what changed.
//   node scripts/release-notes.mjs <folder with the files> <tag> <owner/repo> < changes.md
// Fails when one of the files on the buttons is missing.
import { readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const svg = (body) =>
  `data:image/svg+xml;base64,${Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">${body}</svg>`).toString('base64')}`
const WINDOWS = svg(
  '<path fill="#f25022" d="M1 1h10.5v10.5H1z"/><path fill="#7fba00" d="M12.5 1H23v10.5H12.5z"/><path fill="#00a4ef" d="M1 12.5h10.5V23H1z"/><path fill="#ffb900" d="M12.5 12.5H23V23H12.5z"/>',
)

/** A download button. The README has its own, without sizes (docs/images/download-*.svg). */
export function buttonUrl(system, kind, size) {
  const logo = {
    Mac: 'apple&logoColor=black',
    Windows: encodeURIComponent(WINDOWS),
    Linux: 'linux&logoColor=black',
  }
  const label = encodeURIComponent(size ? `${kind} · ${size}` : kind).replace(/-/g, '--')
  return `https://img.shields.io/badge/${system}-${label}-d6d6d6?style=for-the-badge&labelColor=f5f5f5&logo=${logo[system]}`
}

export function releaseNotes({ tag, repo, sizeOf, changes }) {
  const base = `https://github.com/${repo}/releases/download/${tag}`
  const size = (file) => `${Math.round(sizeOf(file) / 1e6)} MB`
  const button = (system, kind, file) =>
    `<a href="${base}/${file}"><img alt="Download for ${system} (${kind}, ${size(file)})" src="${buttonUrl(system, kind, size(file)).replace(/&/g, '&amp;')}"></a>`
  const link = (text, file) => `<a href="${base}/${file}">${text}</a> (${size(file)})`
  const sums = `<a href="${base}/SHA256SUMS">SHA-256 checksums</a>`
  const beta = tag.includes('-')
    ? '> **This is a beta**, for trying out what is next. Expect rough edges.\n\n'
    : ''
  return `${beta}<p align="center">
  ${button('Mac', '.dmg', 'Atrium-mac-arm64.dmg')}
  ${button('Windows', '.exe', 'Atrium-win-x64.exe')}
  ${button('Linux', '.AppImage', 'Atrium-linux-x64.AppImage')}
</p>
<p align="center">
  <strong>Mac:</strong> Apple Silicon (M1 or newer), macOS 13 Ventura or newer · ${link('.zip instead', 'Atrium-mac-arm64.zip')} · ${link('Intel Mac', 'Atrium-mac-x64.dmg')}<br>
  <strong>Windows:</strong> 10 or newer · ${link('.msi instead', 'Atrium-win-x64.msi')} · ${link('portable', 'Atrium-win-x64-portable.exe')}<br>
  <strong>Linux:</strong> ${link('.deb instead', 'Atrium-linux-x64.deb')}<br>
  ${sums} · <a href="https://github.com/${repo}/releases">all releases</a>
</p>

${changes.trim()}

## Installing

The builds are not signed by Apple or Microsoft yet, so your system warns you the first time:

- **Windows:** choose *More info*, then *Run anyway*.
- **Mac:** open Atrium once, then choose *Open Anyway* under System Settings, Privacy & Security.

Check that a file was built from this repository with \`gh attestation verify <file> --repo ${repo}\`.
`
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [dir, tag, repo] = process.argv.slice(2)
  const sizeOf = (file) => statSync(join(dir, file)).size
  process.stdout.write(releaseNotes({ tag, repo, sizeOf, changes: readFileSync(0, 'utf8') }))
}
