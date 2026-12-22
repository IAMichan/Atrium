// Draws the Atrium logo (the same SVG as components/Logo.tsx) into the icon files.
// Run with Electron itself, nothing to install:  npx electron scripts/make-icons.cjs
const { app, BrowserWindow } = require('electron')
const { mkdirSync, readFileSync, writeFileSync } = require('node:fs')
const { join } = require('node:path')

const root = join(__dirname, '..')
const logo = readFileSync(join(root, 'src/renderer/src/components/atrium.svg'), 'utf8')
// macOS tints the silhouette. Leave a gap between the arch and the folded tail.
const template = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="8 8 48 48">
  <path d="M12 46V30A20 20 0 0 1 52 30V35L40 29A8 8 0 0 0 24 30V38L14 47Q12 49 12 46Z"/>
  <path d="M40 33L52 39Q49 48 38 48H35L28 53V38H36Q40 38 40 33Z"/></svg>`

// Sizes of the ICO file, stored as PNG (Windows Vista and later).
const ICO_SIZES = [16, 24, 32, 48, 64, 128, 256]

// Drawn on a canvas in the page: exact pixels at any display scale, and no visible window needed.
async function render(win, svg, size) {
  const sized = svg.replace('<svg ', `<svg width="${size}" height="${size}" `)
  const source = `data:image/svg+xml;base64,${Buffer.from(sized).toString('base64')}`
  const png = await win.webContents.executeJavaScript(`new Promise((resolve, reject) => {
    const image = new Image()
    image.onerror = () => reject(new Error('the logo could not be drawn'))
    image.onload = () => {
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = ${size}
      canvas.getContext('2d').drawImage(image, 0, 0, ${size}, ${size})
      resolve(canvas.toDataURL('image/png'))
    }
    image.src = ${JSON.stringify(source)}
  })`)
  return Buffer.from(png.split(',')[1], 'base64')
}

function ico(images) {
  const header = Buffer.alloc(6 + images.length * 16)
  header.writeUInt16LE(1, 2)
  header.writeUInt16LE(images.length, 4)
  let offset = header.length
  images.forEach(({ size, png }, i) => {
    const at = 6 + i * 16
    header.writeUInt8(size >= 256 ? 0 : size, at)
    header.writeUInt8(size >= 256 ? 0 : size, at + 1)
    header.writeUInt16LE(1, at + 4)
    header.writeUInt16LE(32, at + 6)
    header.writeUInt32LE(png.length, at + 8)
    header.writeUInt32LE(offset, at + 12)
    offset += png.length
  })
  return Buffer.concat([header, ...images.map((i) => i.png)])
}

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false })
  await win.loadURL('about:blank')
  mkdirSync(join(root, 'build'), { recursive: true })
  mkdirSync(join(root, 'resources'), { recursive: true })
  const out = (dir, name, data) => writeFileSync(join(root, dir, name), data)

  out('build', 'icon.png', await render(win, logo, 1024))
  out('resources', 'icon.png', await render(win, logo, 256))
  const images = []
  for (const size of ICO_SIZES) images.push({ size, png: await render(win, logo, size) })
  out('build', 'icon.ico', ico(images))

  out('resources', 'tray.png', await render(win, logo, 16))
  out('resources', 'tray@2x.png', await render(win, logo, 32))
  out('resources', 'tray@3x.png', await render(win, logo, 48))
  out('resources', 'trayTemplate.png', await render(win, template, 16))
  out('resources', 'trayTemplate@2x.png', await render(win, template, 32))
  app.quit()
})
