/**
 * Atrium's own sticker pack: a round teal character in sixteen moods, drawn here as SVG so
 * nothing is fetched and every network that takes pictures can get them.
 */

export interface PackSticker {
  id: string
  /** What the sticker says, for screen readers and as the file name. */
  /** Not `name`: the build does not translate that. */
  label: string
  svg: string
}

/** Size of a sent sticker, the size WhatsApp and Telegram expect. */
export const STICKER_SIZE = 512

const INK = '#17302d'
const BLUSH = '#ff8f8f'
const RED = '#ef4b5b'
const GOLD = '#ffc531'

// ---- parts ------------------------------------------------------------------------------------

const body = (tilt = 0): string => `
  <g transform="rotate(${tilt} 256 300)">
    <ellipse cx="256" cy="300" rx="202" ry="186" fill="#fff"/>
    <ellipse cx="256" cy="300" rx="186" ry="170" fill="url(#skin)"/>
    <ellipse cx="196" cy="196" rx="70" ry="34" fill="#fff" opacity=".28" transform="rotate(-24 196 196)"/>
  </g>`

const cheeks = `
  <ellipse cx="158" cy="330" rx="30" ry="18" fill="${BLUSH}" opacity=".75"/>
  <ellipse cx="354" cy="330" rx="30" ry="18" fill="${BLUSH}" opacity=".75"/>`

const eye = (x: number): string => `
  <ellipse cx="${x}" cy="270" rx="20" ry="28" fill="${INK}"/>
  <circle cx="${x + 7}" cy="259" r="7" fill="#fff"/>`

const eyes = {
  open: eye(200) + eye(312),
  happy: `<path d="M176 278 q24 -34 48 0 M288 278 q24 -34 48 0" fill="none" stroke="${INK}" stroke-width="14" stroke-linecap="round"/>`,
  shut: `<path d="M176 270 q24 22 48 0 M288 270 q24 22 48 0" fill="none" stroke="${INK}" stroke-width="12" stroke-linecap="round"/>`,
  wink:
    eye(200) +
    `<path d="M288 276 q24 -30 48 0" fill="none" stroke="${INK}" stroke-width="14" stroke-linecap="round"/>`,
  wide: `
    <circle cx="200" cy="266" r="30" fill="#fff"/><circle cx="312" cy="266" r="30" fill="#fff"/>
    <circle cx="200" cy="270" r="16" fill="${INK}"/><circle cx="312" cy="270" r="16" fill="${INK}"/>`,
  hearts: heart(200, 268, 1.1, RED) + heart(312, 268, 1.1, RED),
  stars: star(200, 268, 32, GOLD) + star(312, 268, 32, GOLD),
  cross: `<path d="M180 252 l36 32 M316 252 l-36 32" stroke="${INK}" stroke-width="14" stroke-linecap="round"/>${eye(200)}${eye(312)}`,
  glasses: `
    <path d="M150 250 h212" stroke="${INK}" stroke-width="12"/>
    <rect x="152" y="246" width="92" height="52" rx="20" fill="${INK}"/>
    <rect x="268" y="246" width="92" height="52" rx="20" fill="${INK}"/>
    <path d="M170 260 l24 0" stroke="#fff" stroke-width="8" stroke-linecap="round" opacity=".7"/>`,
  sad: `${eye(200)}${eye(312)}<path d="M168 226 l50 -16 M344 226 l-50 -16" stroke="${INK}" stroke-width="12" stroke-linecap="round"/>`,
}

const mouths = {
  smile: `<path d="M220 340 q36 34 72 0" fill="none" stroke="${INK}" stroke-width="14" stroke-linecap="round"/>`,
  grin: `<path d="M206 328 h100 q0 62 -50 62 q-50 0 -50 -62 z" fill="${INK}"/><path d="M232 372 q24 -16 48 0 q-6 18 -24 18 q-18 0 -24 -18 z" fill="${RED}"/>`,
  o: `<ellipse cx="256" cy="356" rx="22" ry="28" fill="${INK}"/>`,
  frown: `<path d="M222 374 q34 -30 68 0" fill="none" stroke="${INK}" stroke-width="14" stroke-linecap="round"/>`,
  flat: `<path d="M230 356 h52" stroke="${INK}" stroke-width="14" stroke-linecap="round"/>`,
  tongue: `<path d="M216 336 q40 30 80 0" fill="none" stroke="${INK}" stroke-width="14" stroke-linecap="round"/><path d="M262 346 q20 4 22 26 q-12 20 -30 4 z" fill="${RED}"/>`,
  small: `<path d="M240 344 q16 14 32 0" fill="none" stroke="${INK}" stroke-width="12" stroke-linecap="round"/>`,
}

function heart(x: number, y: number, scale: number, fill: string): string {
  return `<path transform="translate(${x} ${y}) scale(${scale})" d="M0 22 C-34 0 -34 -26 -16 -30 C-6 -32 0 -24 0 -18 C0 -24 6 -32 16 -30 C34 -26 34 0 0 22 z" fill="${fill}"/>`
}

function star(x: number, y: number, r: number, fill: string): string {
  const points = Array.from({ length: 10 }, (_, i) => {
    const radius = i % 2 === 0 ? r : r * 0.45
    const angle = (Math.PI / 5) * i - Math.PI / 2
    return `${(x + radius * Math.cos(angle)).toFixed(1)},${(y + radius * Math.sin(angle)).toFixed(1)}`
  })
  return `<polygon points="${points.join(' ')}" fill="${fill}" stroke="#fff" stroke-width="4" stroke-linejoin="round"/>`
}

/** A mitten hand with its thumb out; `up` turns it into a thumbs up. */
function hand(x: number, y: number, up = false, tilt = 0): string {
  const mitten = up
    ? 'M-40 -6 h80 a26 26 0 0 1 0 52 h-80 a26 26 0 0 1 0 -52 z M-10 -6 v-58 a20 20 0 0 1 40 0 v58 z'
    : 'M-34 -50 a34 34 0 0 1 68 0 v64 a34 34 0 0 1 -68 0 z M30 0 l30 -26 a16 16 0 0 1 22 22 l-34 36 z'
  return `
    <g transform="translate(${x} ${y}) rotate(${tilt})">
      <path d="${mitten}" fill="#fff" stroke="#fff" stroke-width="24" stroke-linejoin="round"/>
      <path d="${mitten}" fill="url(#skin)" stroke="#058479" stroke-width="4" stroke-linejoin="round"/>
    </g>`
}

const tear = (x: number, y: number): string =>
  `<path d="M${x} ${y} q-26 40 0 52 q26 -12 0 -52 z" fill="#7cc8ff" stroke="#fff" stroke-width="6"/>`

const zed = (x: number, y: number, s: number): string => {
  const d = `M0 0 h30 l-30 34 h30`
  return `<g transform="translate(${x} ${y}) scale(${s})" fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="${d}" stroke="#fff" stroke-width="20"/><path d="${d}" stroke="${INK}" stroke-width="9"/></g>`
}

const lines = (x: number, y: number): string => {
  const d = `M${x} ${y} q-14 -14 -4 -34 M${x + 22} ${y - 18} q-8 -18 6 -32`
  return `<g fill="none" stroke-linecap="round"><path d="${d}" stroke="#fff" stroke-width="18"/><path d="${d}" stroke="${INK}" stroke-width="8"/></g>`
}

const confetti = [
  [96, 110, '#ff8f8f', 20],
  [420, 96, GOLD, -30],
  [440, 210, '#7cc8ff', 40],
  [70, 230, GOLD, 10],
  [130, 60, '#7cc8ff', -40],
  [370, 50, '#ff8f8f', 60],
]
  .map(
    ([x, y, c, r]) =>
      `<rect x="${x}" y="${y}" width="22" height="12" rx="4" fill="${c}" stroke="#fff" stroke-width="3" transform="rotate(${r} ${x} ${y})"/>`,
  )
  .join('')

const hat = `
  <path d="M256 30 L318 150 H194 Z" fill="${GOLD}" stroke="#fff" stroke-width="12" stroke-linejoin="round" transform="rotate(14 256 150)"/>
  <circle cx="232" cy="34" r="18" fill="${RED}" stroke="#fff" stroke-width="6" transform="rotate(14 256 150)"/>`

const cup = `
  <g transform="translate(330 330)">
    <rect x="-6" y="-6" width="132" height="132" rx="30" fill="#fff"/>
    <rect x="6" y="6" width="108" height="108" rx="22" fill="#f4ede4"/>
    <path d="M114 36 q40 0 40 30 q0 30 -40 30" fill="none" stroke="#fff" stroke-width="26"/>
    <path d="M114 36 q40 0 40 30 q0 30 -40 30" fill="none" stroke="#f4ede4" stroke-width="12"/>
    <rect x="6" y="6" width="108" height="26" rx="12" fill="#8a5a3c"/>
    <path d="M40 -14 q-12 -18 0 -36 M74 -14 q-12 -18 0 -36" fill="none" stroke="#c9bdb1" stroke-width="8" stroke-linecap="round"/>
  </g>`

const check = `
  <circle cx="400" cy="130" r="64" fill="#fff"/><circle cx="400" cy="130" r="52" fill="${GOLD}"/>
  <path d="M374 132 l18 20 l34 -40" fill="none" stroke="${INK}" stroke-width="14" stroke-linecap="round" stroke-linejoin="round"/>`

const question = `<g transform="translate(-20 40)">
  <path d="M380 70 q0 -40 40 -40 q40 0 40 36 q0 26 -30 38 q-10 4 -10 20" fill="none" stroke="#fff" stroke-width="34" stroke-linecap="round"/>
  <path d="M380 70 q0 -40 40 -40 q40 0 40 36 q0 26 -30 38 q-10 4 -10 20" fill="none" stroke="${GOLD}" stroke-width="18" stroke-linecap="round"/>
  <circle cx="420" cy="176" r="18" fill="#fff"/><circle cx="420" cy="176" r="10" fill="${GOLD}"/></g>`

const steam = `<path d="M100 150 q-20 -30 0 -60 M140 140 q-20 -30 0 -60 M396 150 q20 -30 0 -60" fill="none" stroke="${RED}" stroke-width="14" stroke-linecap="round" opacity=".85"/>`

function svg(parts: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">
  <defs>
    <linearGradient id="skin" x1="0" y1="0" x2=".4" y2="1">
      <stop offset="0" stop-color="#3fc9b8"/>
      <stop offset=".6" stop-color="#14a191"/>
      <stop offset="1" stop-color="#058479"/>
    </linearGradient>
  </defs>
  ${parts}
</svg>`
}

const face = (e: string, m: string, blush = true): string => `${blush ? cheeks : ''}${e}${m}`

export const STICKER_PACK: PackSticker[] = [
  {
    id: 'hi',
    label: 'Hi',
    svg: svg(
      body(-6) + face(eyes.happy, mouths.grin) + hand(420, 220, false, 18) + lines(436, 120),
    ),
  },
  { id: 'love', label: 'Love', svg: svg(body() + face(eyes.hearts, mouths.smile)) },
  {
    id: 'laugh',
    label: 'Laughing',
    svg: svg(body(8) + face(eyes.happy, mouths.grin) + tear(146, 262) + tear(366, 262)),
  },
  {
    id: 'thumbs-up',
    label: 'Thumbs up',
    svg: svg(body() + face(eyes.wink, mouths.smile) + hand(410, 400, true, -8)),
  },
  {
    id: 'sad',
    label: 'Sad',
    svg: svg(body() + face(eyes.sad, mouths.frown, false) + tear(218, 300)),
  },
  { id: 'wow', label: 'Wow', svg: svg(body() + face(eyes.wide, mouths.o)) },
  {
    id: 'sleepy',
    label: 'Sleepy',
    svg: svg(body(-4) + face(eyes.shut, mouths.small) + zed(360, 96, 1.4) + zed(430, 44, 1)),
  },
  {
    id: 'party',
    label: 'Party',
    svg: svg(confetti + body() + hat + face(eyes.happy, mouths.grin)),
  },
  {
    id: 'thinking',
    label: 'Thinking',
    svg: svg(body(-8) + face(eyes.open, mouths.flat, false) + question),
  },
  { id: 'coffee', label: 'Coffee', svg: svg(body(-6) + face(eyes.shut, mouths.smile) + cup) },
  {
    id: 'heart',
    label: 'Heart',
    svg: svg(
      heart(256, 250, 7, '#fff') +
        heart(256, 250, 6, RED) +
        `<ellipse cx="190" cy="150" rx="34" ry="18" fill="#fff" opacity=".4" transform="rotate(-30 190 150)"/>`,
    ),
  },
  { id: 'ok', label: 'OK', svg: svg(body() + face(eyes.happy, mouths.smile) + check) },
  { id: 'angry', label: 'Angry', svg: svg(body() + face(eyes.cross, mouths.frown, false) + steam) },
  { id: 'cool', label: 'Sunglasses', svg: svg(body(6) + face(eyes.glasses, mouths.small, false)) },
  { id: 'silly', label: 'Silly', svg: svg(body(-10) + face(eyes.wink, mouths.tongue)) },
  {
    id: 'amazed',
    label: 'Amazed',
    svg: svg(
      body() + face(eyes.stars, mouths.grin) + star(80, 120, 28, GOLD) + star(440, 90, 22, GOLD),
    ),
  },
]

/** A sticker as an image source for the picker. */
export const stickerSrc = (s: PackSticker): string =>
  `data:image/svg+xml;charset=utf-8,${encodeURIComponent(s.svg)}`

/** Draws a sticker as a 512 × 512 WebP file, the format networks take for stickers. */
export async function stickerFile(s: PackSticker): Promise<File> {
  const img = new Image()
  img.src = stickerSrc(s)
  await img.decode()
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = STICKER_SIZE
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Could not draw the sticker')
  ctx.drawImage(img, 0, 0, STICKER_SIZE, STICKER_SIZE)
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, 'image/webp', 0.92),
  )
  if (!blob) throw new Error('Could not draw the sticker')
  const type = blob.type || 'image/webp'
  return new File([blob], `${s.id}.${type.split('/')[1] ?? 'webp'}`, { type })
}
