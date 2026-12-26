/**
 * The way in: a row of arches with a courtyard behind it, drawn in perspective. The page moves the
 * camera (Walk.tsx). One unit is half the width of an arch, y goes up from the eye of the visitor.
 */

export interface View {
  width: number
  height: number
  /** How far the visitor walked, 0 to 1. */
  walked: number
  /** Seconds, for the water and the dust. */
  time: number
  /** Where the pointer is, -1 to 1. */
  lookX: number
  lookY: number
  night: boolean
}

export interface Camera {
  x: number
  y: number
  unit: number
  z: number
  lookX: number
  lookY: number
}

type Colour = readonly [number, number, number]

const WALLS = 6
const GAP = 0.9
const THICK = 0.2
const SPRING = 0.85
const FLOOR = -1.1
const NEAR = 0.05
/** Where the visitor stands at first and at last. */
const FROM = -1
const TO = WALLS * GAP - 0.55
const HILLS = 10

const clamp = (v: number, low = 0, high = 1): number => Math.min(high, Math.max(low, v))
const mix = (a: number, b: number, t: number): number => a + (b - a) * t
/** 0 before `from`, 1 after `to`, and smooth in between. */
export const smooth = (from: number, to: number, v: number): number => {
  const t = clamp((v - from) / (to - from))
  return t * t * (3 - 2 * t)
}
const blend = (a: Colour, b: Colour, t: number): Colour => [
  mix(a[0], b[0], t),
  mix(a[1], b[1], t),
  mix(a[2], b[2], t),
]
const css = (c: Colour, alpha = 1): string =>
  `rgb(${c.map((v) => Math.round(v)).join(' ')} / ${alpha})`

interface Palette {
  sky: [number, Colour][]
  hills: Colour[]
  water: [Colour, Colour]
  stone: Colour
  sun: Colour
  light: Colour
  /** Between the colour of a wall and the light: without it the two turn grey. */
  pale: Colour
  near: Colour
  far: Colour
  bloom: number
}

const DAY: Palette = {
  sky: [
    [0, [112, 190, 190]],
    [0.45, [178, 222, 208]],
    [0.78, [253, 232, 200]],
    [1, [255, 205, 158]],
  ],
  hills: [
    [150, 196, 186],
    [84, 158, 148],
    [26, 106, 97],
  ],
  water: [
    [255, 218, 178],
    [66, 158, 150],
  ],
  stone: [226, 232, 220],
  sun: [255, 250, 232],
  light: [255, 220, 172],
  pale: [142, 226, 200],
  near: [2, 40, 39],
  far: [84, 196, 174],
  bloom: 0.2,
}

const NIGHT: Palette = {
  sky: [
    [0, [5, 16, 28]],
    [0.5, [9, 38, 52]],
    [0.85, [22, 82, 88]],
    [1, [62, 130, 124]],
  ],
  hills: [
    [20, 72, 78],
    [11, 48, 54],
    [5, 28, 33],
  ],
  water: [
    [58, 122, 118],
    [6, 30, 38],
  ],
  stone: [16, 38, 42],
  sun: [238, 250, 244],
  light: [168, 240, 222],
  pale: [66, 176, 160],
  near: [2, 17, 19],
  far: [30, 104, 101],
  bloom: 0.13,
}

export function cameraOf(view: View): Camera {
  const { width: w, height: h, walked } = view
  // Beside the words where there is room, and under them on a phone.
  const wide = w > 860
  const middle = smooth(0.02, 0.34, walked)
  const unit = wide ? Math.min(h * 0.272, w * 0.2) : Math.min(h * 0.155, w * 0.37)
  const y = wide ? h * 0.6 : h - 1.42 * unit
  const t = clamp(walked / 0.74)
  return {
    x: mix(w * (wide ? 0.735 : 0.5), w * 0.5, middle),
    y: mix(y, h * 0.64, middle),
    unit: mix(unit, Math.max(unit, h * 0.24), middle),
    // Slow at the door and at the end.
    z: mix(FROM, TO, mix(t, t * t * (3 - 2 * t), 0.7)),
    lookX: view.lookX * 0.07,
    lookY: view.lookY * 0.035,
  }
}

/** Where a point is on the screen, and how many pixels a unit is there. */
export function project(c: Camera, x: number, y: number, z: number) {
  const scale = c.unit / Math.max(NEAR, z - c.z)
  return { x: c.x + (x - c.lookX) * scale, y: c.y - (y - c.lookY) * scale, scale, far: z - c.z }
}

function opening(path: Path2D, c: Camera, z: number, grow = 0): void {
  const at = project(c, 0, SPRING, z)
  const r = (1 + grow) * at.scale
  const floor = project(c, 0, FLOOR, z).y
  path.moveTo(at.x - r, floor + 1)
  path.lineTo(at.x - r, at.y)
  path.arc(at.x, at.y, r, Math.PI, 0)
  path.lineTo(at.x + r, floor + 1)
  path.closePath()
}

function courtyard(g: CanvasRenderingContext2D, view: View, c: Camera, p: Palette): void {
  const { width: w, height: h, time } = view
  const horizon = project(c, 0, 0, 60).y
  // The sky is as high as what can be seen of it, so its colours are there from the start.
  const top = Math.min(horizon - 40, project(c, 0, SPRING + 1.3, WALLS * GAP - 0.4).y)
  const sky = g.createLinearGradient(0, Math.max(top, horizon - h * 0.7), 0, horizon)
  for (const [at, colour] of p.sky) sky.addColorStop(at, css(colour))
  g.fillStyle = sky
  g.fillRect(0, 0, w, horizon + 1)

  const sun = project(c, view.night ? 0.95 : 0.55, view.night ? 3 : 1.75, HILLS)
  if (view.night) {
    g.fillStyle = css(p.sun)
    for (let i = 0; i < 90; i += 1) {
      const star = project(c, ((i * 7.31) % 24) - 12, 1.4 + ((i * 3.77) % 8.5), HILLS)
      g.globalAlpha = 0.25 + 0.5 * Math.abs(Math.sin(i * 12.9 + time * 0.5))
      g.fillRect(star.x, star.y, 1.4, 1.4)
    }
    g.globalAlpha = 1
  }
  const glow = g.createRadialGradient(sun.x, sun.y, 0, sun.x, sun.y, sun.scale * 7)
  glow.addColorStop(0, css(p.sun, view.night ? 0.5 : 0.95))
  glow.addColorStop(0.14, css(p.light, view.night ? 0.2 : 0.55))
  glow.addColorStop(1, css(p.light, 0))
  g.fillStyle = glow
  g.fillRect(0, 0, w, horizon)
  g.fillStyle = css(p.sun)
  g.beginPath()
  g.arc(sun.x, sun.y, sun.scale * 0.36, 0, 7)
  g.fill()

  p.hills.forEach((colour, i) => {
    const { x, y, scale } = project(c, 0, 0, HILLS - i * 1.1)
    g.fillStyle = css(colour)
    g.beginPath()
    g.moveTo(0, horizon + 1)
    for (let px = 0; px <= w + 6; px += 6) {
      const wx = (px - x) / scale + i * 5.3
      const rise =
        (1.02 - i * 0.3) *
        (0.62 +
          0.36 * Math.sin(wx * 0.62 + i) +
          0.17 * Math.sin(wx * 1.43 + i * 2) +
          0.05 * Math.sin(wx * 3.7))
      g.lineTo(px, y - Math.max(0, rise) * scale)
    }
    g.lineTo(w, horizon + 1)
    g.fill()
  })

  const shore = Math.min(h + 2, project(c, 0, FLOOR, WALLS * GAP + 1.3).y)
  const water = g.createLinearGradient(0, horizon, 0, shore)
  water.addColorStop(0, css(p.water[0]))
  water.addColorStop(1, css(p.water[1]))
  g.fillStyle = water
  g.fillRect(0, horizon, w, shore - horizon)
  // The sun in the water, broken by small waves.
  g.fillStyle = css(p.sun)
  const deep = shore - horizon
  for (let i = 0; i < 26; i += 1) {
    const t = (i + 0.5) / 26
    const wave = Math.sin(i * 2.4 + time * (0.9 + (i % 3) * 0.3))
    const half = sun.scale * (0.16 + t * 0.75) * (0.7 + 0.3 * wave)
    g.globalAlpha = (1 - t) * 0.6 + 0.08
    g.fillRect(
      sun.x - half + wave * 6 * t,
      horizon + t * t * deep,
      half * 2,
      Math.max(0.6, deep * 0.018 * (0.3 + t)),
    )
  }
  g.globalAlpha = 1

  const stone = g.createLinearGradient(0, shore, 0, Math.max(shore + 1, h))
  stone.addColorStop(0, css(blend(p.stone, p.light, 0.35)))
  stone.addColorStop(1, css(p.stone))
  g.fillStyle = stone
  g.fillRect(0, shore, w, Math.max(0, h - shore) + 1)
}

/** A colour with light on it. */
const lit = (p: Palette, colour: Colour, t: number): Colour =>
  t < 0.5 ? blend(colour, p.pale, t * 2) : blend(p.pale, p.light, t * 2 - 1)

/** How the distance and the light change the colour of a wall. */
const wallColour = (p: Palette, far: number): Colour =>
  blend(p.near, p.far, clamp((far - 0.2) / 5.4) ** 0.85)

function wall(g: CanvasRenderingContext2D, view: View, c: Camera, p: Palette, z: number): void {
  const { width: w, height: h } = view
  const front = project(c, 0, SPRING, z)
  if (front.far < NEAR) return
  const s = front.scale
  const base = project(c, 0, FLOOR, z).y
  const colour = wallColour(p, front.far)
  const edge = lit(p, colour, 0.62)
  const hole = new Path2D()
  opening(hole, c, z)

  // The thickness of the wall, with the light on one side.
  const inner = new Path2D(hole)
  opening(inner, c, z + THICK)
  const reveal = g.createLinearGradient(front.x - s, 0, front.x + s, 0)
  reveal.addColorStop(0, css(lit(p, colour, 0.78)))
  reveal.addColorStop(0.2, css(lit(p, colour, 0.5)))
  reveal.addColorStop(0.62, css(blend(colour, p.near, 0.3)))
  reveal.addColorStop(1, css(lit(p, colour, 0.16)))
  g.save()
  g.clip(hole)
  g.fillStyle = reveal
  g.fill(inner, 'evenodd')
  // The doorstep lies in the light.
  const step = project(c, 0, FLOOR, z + THICK).y
  g.fillStyle = css(lit(p, colour, 0.72))
  g.fillRect(front.x - s, step, s * 2, base - step + 1)
  g.restore()

  // The floor on this side of it, with the light that falls through the door.
  if (base < h) {
    const next = project(c, 0, FLOOR, Math.max(c.z + 0.3, z - GAP))
    const end = Math.min(h, next.y)
    const floor = g.createLinearGradient(0, base, 0, end)
    floor.addColorStop(0, css(lit(p, colour, 0.14)))
    floor.addColorStop(1, css(blend(wallColour(p, front.far - GAP), p.near, 0.3)))
    g.fillStyle = floor
    g.fillRect(0, base, w, h - base)
    const spill = g.createLinearGradient(0, base, 0, next.y)
    spill.addColorStop(0, css(lit(p, colour, 0.72)))
    spill.addColorStop(0.5, css(lit(p, colour, 0.46), 0.75))
    spill.addColorStop(1, css(p.pale, 0.05))
    g.fillStyle = spill
    g.beginPath()
    g.moveTo(front.x - s, base)
    g.lineTo(front.x + s, base)
    g.lineTo(next.x + next.scale * 0.92, next.y)
    g.lineTo(next.x - next.scale * 1.3, next.y)
    g.fill()
  }

  const face = new Path2D()
  face.rect(-10, -10, w + 20, base + 10)
  opening(face, c, z)
  const shine = g.createRadialGradient(front.x, front.y, s * 0.9, front.x, front.y, s * 3.6)
  shine.addColorStop(0, css(blend(colour, p.far, 0.3)))
  shine.addColorStop(0.35, css(blend(colour, p.far, 0.1)))
  shine.addColorStop(1, css(blend(colour, p.near, 0.35)))
  g.fillStyle = shine
  g.fill(face, 'evenodd')

  // The edge of the arch catches the light, and a band of stone goes around it.
  g.lineWidth = Math.max(0.6, s * 0.012)
  g.strokeStyle = css(edge, 0.85)
  g.stroke(hole)
  const band = new Path2D()
  band.arc(front.x, front.y, s * 1.17, Math.PI, 0)
  g.lineWidth = Math.max(0.5, s * 0.007)
  g.strokeStyle = css(edge, 0.3)
  g.stroke(band)
  for (const side of [-1, 1]) {
    const x = front.x + side * s * 1.1
    g.fillStyle = css(lit(p, colour, 0.2))
    g.fillRect(x - s * 0.125, front.y, s * 0.25, s * 0.05)
    g.fillStyle = css(blend(colour, p.near, 0.4), 0.8)
    g.fillRect(x - s * 0.105, front.y + s * 0.05, s * 0.21, s * 0.018)
  }
}

function haze(g: CanvasRenderingContext2D, view: View, c: Camera, p: Palette, z: number): void {
  const at = project(c, 0.1, 0.35, z)
  if (at.far < NEAR) return
  const r = at.scale * 2.5
  const a = p.bloom * clamp(at.far / 0.8)
  const light = g.createRadialGradient(at.x, at.y, 0, at.x, at.y, r)
  light.addColorStop(0, css(p.light, a * 1.3))
  light.addColorStop(0.22, css(blend(p.light, p.pale, 0.6), a * 0.7))
  light.addColorStop(0.5, css(p.pale, a * 0.4))
  light.addColorStop(1, css(p.pale, 0))
  g.fillStyle = light
  g.fillRect(
    Math.max(0, at.x - r),
    Math.max(0, at.y - r),
    Math.min(view.width, r * 2),
    Math.min(view.height, r * 2),
  )
}

function dust(g: CanvasRenderingContext2D, view: View, c: Camera, p: Palette): void {
  g.fillStyle = css(p.sun)
  for (let i = 0; i < 46; i += 1) {
    const x = (((i * 0.618 + view.time * 0.006 * (1 + (i % 3))) % 1) - 0.5) * 1.5
    const y = ((i * 0.377 + view.time * 0.008) % 1) * 2.3 - 0.95
    const at = project(c, x, y, ((i * 0.733) % 1) * WALLS * GAP)
    if (at.far < 0.3) continue
    g.globalAlpha = (0.2 + 0.4 * Math.abs(Math.sin(i + view.time * 0.4))) * clamp(at.far - 0.3)
    g.beginPath()
    g.arc(at.x, at.y, clamp(at.scale * 0.006, 0.6, 2.4), 0, 7)
    g.fill()
  }
  g.globalAlpha = 1
}

export function draw(g: CanvasRenderingContext2D, view: View): void {
  const p = view.night ? NIGHT : DAY
  const c = cameraOf(view)
  courtyard(g, view, c, p)
  for (let i = WALLS - 1; i >= 0; i -= 1) {
    haze(g, view, c, p, i * GAP + 0.4)
    wall(g, view, c, p, i * GAP)
  }
  haze(g, view, c, p, 0)
  dust(g, view, c, p)
}
