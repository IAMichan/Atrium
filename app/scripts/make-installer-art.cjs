// Draws the pictures of the installers: the side panel of the Windows wizard and the window of
// the Mac disk image. Run with Electron itself, nothing to install:  npm run installer-art
const { app, BrowserWindow } = require('electron')
const { readFileSync, writeFileSync } = require('node:fs')
const { join } = require('node:path')

const root = join(__dirname, '..')
const inter = readFileSync(
  join(root, 'node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2'),
).toString('base64')

// The logo without its square. The white arch is the way into a courtyard (an atrium), where people
// come together; the mint part makes it a chat bubble.
const logo = readFileSync(join(root, 'src/renderer/src/components/atrium.svg'), 'utf8')
const ribbon = logo.match(/<linearGradient id="ribbon"[\s\S]*?<\/linearGradient>/)[0]
const mark = logo.match(/<path [^>]*\/>/g).join('')

// The logo, large, with echoes of itself behind it: the arch with its slanted foot and the ribbon
// that folds into the tail. They all grow from the point between foot and tail (26 38), so their
// edges stay in line. The colours are those of the square of the logo. The top edge is one
// flat colour, the same as the title bar in build/installer.nsh.
const outline =
  'M12 46V30A20 20 0 0 1 52 30V35C52 43 46 48 38 48H35L30 53Q28 54.6 28 52V38H24L14 47Q12 48.8 12 46Z'
const echo = (scale) =>
  `<g transform="translate(${135 - 6 * 3.7} ${214 + 6.5 * 3.7}) scale(${3.7 * scale}) translate(-26 -38)">
    <path d="${outline}" fill="url(#echo)"/></g>`
const side = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 270 440">
  <defs>
    ${ribbon}
    <linearGradient id="sky" x1="0" y1="0" x2=".25" y2="1">
      <stop offset="0" stop-color="#058479"/><stop offset="1" stop-color="#043F3D"/>
    </linearGradient>
    <linearGradient id="top" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#058479"/><stop offset="1" stop-color="#058479" stop-opacity="0"/>
    </linearGradient>
    <radialGradient id="glow" cx="1" cy="1" r=".85">
      <stop offset="0" stop-color="#0B9D8E"/><stop offset="1" stop-color="#058479" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="echo" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#7CF0D8" stop-opacity=".14"/>
      <stop offset="1" stop-color="#7CF0D8" stop-opacity=".09"/>
    </linearGradient>
    <filter id="shadow" x="-30%" y="-30%" width="160%" height="170%">
      <feDropShadow dx="0" dy="2.5" stdDeviation="3" flood-color="#02292A" flood-opacity=".4"/>
    </filter>
  </defs>
  <rect width="270" height="440" fill="url(#sky)"/>
  <rect width="270" height="440" fill="url(#glow)"/>
  ${[2.5, 1.85, 1.38].map(echo).join('')}
  <rect width="270" height="60" fill="url(#top)"/>
  <g transform="translate(135 214) scale(3.7) translate(-32 -31.5)" filter="url(#shadow)">${mark}</g>
</svg>`

// The disk image: the app on the left, the Applications folder on the right inside the logo, drawn
// thinner. The places of the icons are in electron-builder.yml.
// Finder writes the names under the icons in black or in white, so they get a middle tone.
const label = (x, w) =>
  `<rect x="${x - w / 2}" y="260" width="${w}" height="24" rx="12" fill="#0F8278"/>`
const GATE =
  'M-92 114V0A92 92 0 0 1 92 0V70C92 110 66 134 30 134H-18L-40 154Q-48 160 -48 150V114L-72 96L-88 116Q-92 120 -92 114Z'
const dmg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 660 440">
  <defs>
    <style>
      @font-face { font-family: Inter; font-weight: 100 900; src: url(data:font/woff2;base64,${inter}); }
      text { font-family: Inter; text-anchor: middle; }
    </style>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#FFFFFF"/><stop offset=".6" stop-color="#EDF8F6"/><stop offset="1" stop-color="#DDF4EF"/>
    </linearGradient>
    ${ribbon}
    <linearGradient id="hall" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#2BB5A5"/><stop offset=".48" stop-color="#058479"/><stop offset="1" stop-color="#043F3D"/>
    </linearGradient>
    <linearGradient id="arrow" gradientUnits="userSpaceOnUse" x1="242" y1="0" x2="342" y2="0">
      <stop offset="0" stop-color="#7CF0D8"/><stop offset="1" stop-color="#0B6A62"/>
    </linearGradient>
  </defs>
  <rect width="660" height="440" fill="url(#bg)"/>
  <text x="330" y="46" font-size="23" font-weight="650" letter-spacing="-.4" fill="#15171C">Drag Atrium to Applications</text>
  <text x="330" y="70" font-size="13" fill="#626877">Then open it from there, like any other app.</text>
  <g transform="translate(490 180)">
    <path d="${GATE}" fill="#2BB5A5" stroke="#2BB5A5" stroke-width="22" stroke-linejoin="round" opacity=".13"/>
    <path d="M-72 0A72 72 0 0 1 72 0V70Q72 114 28 114H-48L-72 96Z" fill="#FFFFFF"/>
    <path d="M72 0H92V70C92 110 66 134 30 134H-18L-40 154Q-48 160 -48 150V114H28Q72 114 72 70Z" fill="url(#ribbon)"/>
    <path d="M-92 114V0A92 92 0 0 1 92 0V14L72 2V0A72 72 0 0 0 -72 0V96L-88 116Q-92 120 -92 114Z" fill="url(#hall)"/>
  </g>
  <path d="M250 196H338M318 175L339 196L318 217" fill="none" stroke="url(#arrow)" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>
  ${label(170, 72)}${label(490, 108)}
  <text x="330" y="366" font-size="12.5" font-weight="600" fill="#474D5A">Does your Mac stop Atrium the first time?</text>
  <text x="330" y="386" font-size="12.5" fill="#626877">Go to System Settings, Privacy &amp; Security, and choose Open Anyway.</text>
</svg>`

async function render(win, svg, width, height) {
  const url = `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`
  const png = await win.webContents.executeJavaScript(`(async () => {
    const image = new Image(${width}, ${height})
    image.src = ${JSON.stringify(url)}
    await image.decode()
    // The font inside the picture loads a moment after the picture itself.
    await new Promise((resolve) => setTimeout(resolve, 500))
    const canvas = Object.assign(document.createElement('canvas'), { width: ${width}, height: ${height} })
    canvas.getContext('2d').drawImage(image, 0, 0, ${width}, ${height})
    return canvas.toDataURL('image/png').split(',')[1]
  })()`)
  return Buffer.from(png, 'base64')
}

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false })
  await win.loadURL('data:text/html,<body></body>')
  const out = (name, data) => writeFileSync(join(root, 'build', name), data)
  // Sharp up to a screen at 200%; the wizard scales it to the size it needs.
  out('installer-side.png', await render(win, side, 540, 880))
  out('dmg-background.png', await render(win, dmg, 660, 440))
  out('dmg-background@2x.png', await render(win, dmg, 1320, 880))
  app.quit()
})
