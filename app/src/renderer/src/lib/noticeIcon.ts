import type { NetworkID } from '@/api/types'
import { avatarColor, initials } from './colors'
import { LOGOS } from './logos'

/** Whose face goes on a notification, and the network they wrote on. */
export interface Face {
  name: string
  seed: string
  url?: string
  network: NetworkID
}

const SIZE = 128
const BADGE = 54
/** A photo that takes longer is left out: the message should not wait for it. */
const PHOTO_MS = 1500

/** The logo of a network on its tile, as NetworkBadge shows it. False when there is none. */
async function drawLogo(
  ctx: CanvasRenderingContext2D,
  network: NetworkID,
  x: number,
  y: number,
  size: number,
): Promise<boolean> {
  const logo = LOGOS[network]
  if (!logo) return false
  const colors = logo.tile.match(/#[0-9a-f]{6}/gi) ?? ['#6B7280']
  // The tiles are written for CSS. All but the plain "from top to bottom" ones start below.
  if (!logo.tile.startsWith('linear-gradient(#')) colors.reverse()
  const fill = ctx.createLinearGradient(0, y, 0, y + size)
  colors.forEach((c, i) => fill.addColorStop(colors.length > 1 ? i / (colors.length - 1) : 0, c))
  ctx.beginPath()
  ctx.roundRect(x, y, size, size, size * 0.28)
  ctx.fillStyle = fill
  ctx.fill()
  const mark = size * logo.scale
  const at = (size - mark) / 2
  if (logo.image) {
    const image = new Image()
    image.src = logo.image
    await image.decode()
    ctx.drawImage(image, x + at, y + at, mark, mark)
    return true
  }
  ctx.save()
  ctx.translate(x + at, y + at)
  ctx.scale(mark / 24, mark / 24)
  for (const p of logo.paths) {
    ctx.fillStyle = p.fill ?? '#fff'
    ctx.fill(new Path2D(p.d))
  }
  ctx.restore()
  return true
}

function canvas(width: number, height = width): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const el = document.createElement('canvas')
  el.width = width
  el.height = height
  const ctx = el.getContext('2d')
  if (!ctx) throw new Error('No canvas')
  return [el, ctx]
}

async function photo(url: string): Promise<ImageBitmap | null> {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(PHOTO_MS) })
    return response.ok ? await createImageBitmap(await response.blob()) : null
  } catch {
    return null
  }
}

/**
 * The picture of a notification: the photo of the chat, or its initials, with the logo of the network
 * on the corner. `src` is where the photo can be loaded. sw.js draws the same for a browser.
 */
export async function noticeIcon(face: Face, src: string | undefined): Promise<string | undefined> {
  try {
    const [el, ctx] = canvas(SIZE)
    const image = src ? await photo(src) : null
    ctx.save()
    ctx.beginPath()
    ctx.arc(SIZE / 2, SIZE / 2, SIZE / 2, 0, Math.PI * 2)
    ctx.clip()
    ctx.fillStyle = image ? '#fff' : avatarColor(face.seed)
    ctx.fillRect(0, 0, SIZE, SIZE)
    if (image) {
      const side = Math.min(image.width, image.height)
      const [x, y] = [(image.width - side) / 2, (image.height - side) / 2]
      ctx.drawImage(image, x, y, side, side, 0, 0, SIZE, SIZE)
    } else {
      ctx.fillStyle = '#fff'
      ctx.font = `600 ${SIZE * 0.38}px system-ui, sans-serif`
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText(initials(face.name) ?? '#', SIZE / 2, SIZE / 2 + 3)
    }
    ctx.restore()
    if (LOGOS[face.network]) {
      const at = SIZE - BADGE
      ctx.globalCompositeOperation = 'destination-out'
      ctx.beginPath()
      ctx.roundRect(at - 5, at - 5, BADGE + 10, BADGE + 10, BADGE * 0.34)
      ctx.fill()
      ctx.globalCompositeOperation = 'source-over'
      await drawLogo(ctx, face.network, at, at, BADGE)
    }
    return el.toDataURL('image/png')
  } catch {
    return undefined // the notification goes without
  }
}

/** The room for a photo in a notification is twice as wide as it is high, on Windows and Android. */
const WIDE = [1440, 720] as const

/**
 * A photo that somebody sent, whole, with its own colours blurred beside it: the system would cut off
 * what does not fit. sw.js draws the same for a browser.
 */
export async function noticePhoto(src: string): Promise<string | undefined> {
  try {
    const image = await photo(src)
    if (!image) return undefined
    const [w, h] = WIDE
    const [tiny, small] = canvas(16, 8)
    small.fillStyle = '#fff' // below a sticker
    small.fillRect(0, 0, 16, 8)
    small.drawImage(image, 0, 0, 16, 8)
    const [el, ctx] = canvas(w, h)
    ctx.drawImage(tiny, 0, 0, w, h)
    const scale = Math.min(w / image.width, h / image.height)
    const [iw, ih] = [image.width * scale, image.height * scale]
    ctx.drawImage(image, (w - iw) / 2, (h - ih) / 2, iw, ih)
    return el.toDataURL('image/jpeg', 0.85)
  } catch {
    return undefined
  }
}

/** The cache where sw.js finds the logos. They are the same for everybody. */
const KEPT = 'atrium-logos-1'

/** Keeps the logos for the notifications of this browser, which come while no page is open. */
export async function keepLogos(): Promise<void> {
  const cache = await caches.open(KEPT)
  const have = new Set((await cache.keys()).map((r) => new URL(r.url).pathname))
  for (const network of Object.keys(LOGOS)) {
    if (have.has(`/logo/${network}`)) continue
    const [el, ctx] = canvas(SIZE)
    await drawLogo(ctx, network, 0, 0, SIZE)
    const png = await new Promise<Blob | null>((done) => el.toBlob(done))
    if (png) await cache.put(`/logo/${network}`, new Response(png))
  }
}
