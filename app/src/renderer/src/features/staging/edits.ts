/** Changes to a photo before it is sent. The photo itself stays as it is; they are drawn over it. */
export interface Point {
  x: number
  y: number
}

export interface Size {
  width: number
  height: number
}

export interface Box extends Point, Size {}

export type Filter = 'pop' | 'mono' | 'cool' | 'warm' | 'film'

export const FILTERS: { id: Filter; label: string }[] = [
  { id: 'pop', label: 'Pop' },
  { id: 'mono', label: 'B&W' },
  { id: 'cool', label: 'Cool' },
  { id: 'warm', label: 'Warm' },
  { id: 'film', label: 'Film' },
]

/** Places and sizes are in pixels of the photo as it was at that moment. */
export type Edit =
  /** Always the first one: it is for the photo, not for what is drawn on it. */
  | { type: 'filter'; name: Filter }
  | { type: 'rotate' }
  | { type: 'crop'; box: Box }
  | { type: 'draw'; points: Point[]; color: string; width: number }
  | { type: 'box'; box: Box; color: string; width: number }
  | { type: 'blur'; box: Box }
  /** An emoji is a label too. `x` and `y` are its middle. */
  | { type: 'label'; x: number; y: number; text: string; color: string; size: number }

export type Label = Extract<Edit, { type: 'label' }>

export interface History {
  past: Edit[][]
  now: Edit[]
  future: Edit[][]
}

export const NO_EDITS: History = { past: [], now: [], future: [] }

export const commit = (h: History, now: Edit[]): History => ({
  past: [...h.past, h.now],
  now,
  future: [],
})

export function undo(h: History): History {
  const last = h.past.at(-1)
  return last ? { past: h.past.slice(0, -1), now: last, future: [h.now, ...h.future] } : h
}

export function redo(h: History): History {
  const [next, ...future] = h.future
  return next ? { past: [...h.past, h.now], now: next, future } : h
}

export const filterOf = (edits: Edit[]): Filter | null =>
  edits.find((e) => e.type === 'filter')?.name ?? null

/** The same changes with another filter, or without one. */
export function withFilter(edits: Edit[], name: Filter | null): Edit[] {
  const rest = edits.filter((e) => e.type !== 'filter')
  return name ? [{ type: 'filter', name }, ...rest] : rest
}

/** The longest side of a photo that is not sent in HD. */
export const SMALL_SIDE = 1600
export const hasHd = (size: Size): boolean => Math.max(size.width, size.height) > SMALL_SIDE

/** The size a photo goes out in without HD, in the same shape. */
export function smaller(size: Size): Size {
  const scale = Math.min(1, SMALL_SIDE / Math.max(size.width, size.height))
  return {
    width: Math.max(1, Math.round(size.width * scale)),
    height: Math.max(1, Math.round(size.height * scale)),
  }
}

/** The size of the photo after these changes, never the photo itself: that cannot be spread. */
export function sizeAfter(size: Size, edits: Edit[]): Size {
  return edits.reduce<Size>(
    (s, e) => {
      if (e.type === 'rotate') return { width: s.height, height: s.width }
      if (e.type === 'crop') return { width: e.box.width, height: e.box.height }
      return s
    },
    { width: size.width, height: size.height },
  )
}

/** The box between two corners, in whole pixels and inside the photo. */
export function boxOf(a: Point, b: Point, size: Size): Box {
  const inside = (v: number, max: number): number => Math.round(Math.min(max, Math.max(0, v)))
  const x = inside(Math.min(a.x, b.x), size.width)
  const y = inside(Math.min(a.y, b.y), size.height)
  return {
    x,
    y,
    width: inside(Math.max(a.x, b.x), size.width) - x,
    height: inside(Math.max(a.y, b.y), size.height) - y,
  }
}

/** Moves a box, or one or two of its sides ("n", "se"), without leaving the photo. */
export function dragBox(box: Box, side: string, by: Point, size: Size, least: number): Box {
  const clamp = (v: number, min: number, max: number): number => Math.min(max, Math.max(min, v))
  if (side === 'move') {
    return {
      ...box,
      x: Math.round(clamp(box.x + by.x, 0, size.width - box.width)),
      y: Math.round(clamp(box.y + by.y, 0, size.height - box.height)),
    }
  }
  const minW = Math.min(least, box.width)
  const minH = Math.min(least, box.height)
  let [left, top, right, bottom] = [box.x, box.y, box.x + box.width, box.y + box.height]
  if (side.includes('w')) left = clamp(left + by.x, 0, right - minW)
  if (side.includes('e')) right = clamp(right + by.x, left + minW, size.width)
  if (side.includes('n')) top = clamp(top + by.y, 0, bottom - minH)
  if (side.includes('s')) bottom = clamp(bottom + by.y, top + minH, size.height)
  return boxOf({ x: left, y: top }, { x: right, y: bottom }, size)
}

/**
 * The label under a point, the top one first. One from before a crop or a turn is part of the photo
 * by now, so it cannot be moved any more.
 */
export function labelAt(
  edits: Edit[],
  at: Point,
  widthOf: (label: Label) => number,
): number | null {
  for (let i = edits.length - 1; i >= 0; i -= 1) {
    const e = edits[i]
    if (!e || e.type === 'crop' || e.type === 'rotate') return null
    if (
      e.type === 'label' &&
      Math.abs(at.x - e.x) <= widthOf(e) / 2 &&
      Math.abs(at.y - e.y) <= e.size * 0.7
    )
      return i
  }
  return null
}

/** Three steps for lines, text and emoji, in proportion to the photo. */
export type Step = 0 | 1 | 2
const unit = (size: Size): number => Math.max(size.width, size.height) / 200
export const lineWidth = (size: Size, step: Step): number =>
  Math.max(1, unit(size) * ([0.7, 1.4, 3] as const)[step])
export const textSize = (size: Size, step: Step): number =>
  Math.max(8, unit(size) * ([5, 8, 14] as const)[step])
export const emojiSize = (size: Size, step: Step): number =>
  Math.max(12, unit(size) * ([12, 20, 36] as const)[step])

export const FONT = "'Inter Variable', Inter, system-ui, sans-serif"
export const fontOf = (label: Label): string => `600 ${label.size}px ${FONT}`

type Canvas = HTMLCanvasElement
type Context = CanvasRenderingContext2D

function contextOf(canvas: Canvas): Context {
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('No canvas')
  return ctx
}

function blank(size: Size): Canvas {
  const canvas = document.createElement('canvas')
  canvas.width = size.width
  canvas.height = size.height
  return canvas
}

/** Large blocks, so nobody can work out what was there. */
function pixelate(ctx: Context, box: Box): void {
  if (box.width < 1 || box.height < 1) return
  const block = Math.max(
    16,
    Math.min(ctx.canvas.width, ctx.canvas.height) / 25,
    Math.min(box.width, box.height) / 3,
  )
  const small = blank({
    width: Math.max(1, Math.round(box.width / block)),
    height: Math.max(1, Math.round(box.height / block)),
  })
  const to = contextOf(small)
  to.imageSmoothingQuality = 'high'
  to.drawImage(ctx.canvas, box.x, box.y, box.width, box.height, 0, 0, small.width, small.height)
  ctx.save()
  ctx.imageSmoothingEnabled = false
  // Nothing of what was there may shine through the edge of a see-through picture.
  ctx.clearRect(box.x, box.y, box.width, box.height)
  ctx.drawImage(small, box.x, box.y, box.width, box.height)
  ctx.restore()
}

/** Colours laid over the photo, or the photo over itself (null). Safari has no `ctx.filter`. */
const LAYERS: Record<Filter, [GlobalCompositeOperation, string | null, number][]> = {
  pop: [['overlay', null, 0.45]],
  mono: [
    ['saturation', '#808080', 1],
    ['soft-light', null, 0.35],
  ],
  cool: [['soft-light', '#2f7bff', 0.45]],
  warm: [['soft-light', '#ff9a3c', 0.5]],
  film: [
    ['saturation', '#808080', 0.35],
    ['soft-light', '#e0a060', 0.35],
    ['lighten', '#2a2a3a', 1],
  ],
}

/** Puts a filter over the photo on this canvas. What is see-through in the photo stays so. */
export function applyFilter(ctx: Context, name: Filter, photo: CanvasImageSource): void {
  const { canvas } = ctx
  ctx.save()
  for (const [mode, color, alpha] of LAYERS[name]) {
    ctx.globalCompositeOperation = mode
    ctx.globalAlpha = alpha
    if (color) {
      ctx.fillStyle = color
      ctx.fillRect(0, 0, canvas.width, canvas.height)
    } else ctx.drawImage(canvas, 0, 0)
  }
  ctx.globalAlpha = 1
  ctx.globalCompositeOperation = 'destination-in'
  ctx.drawImage(photo, 0, 0)
  ctx.restore()
}

/** Draws one change on top of what is there; a crop or a turn needs a new canvas, see `render`. */
export function drawEdit(ctx: Context, e: Edit): void {
  if (e.type === 'blur') return pixelate(ctx, e.box)
  ctx.save()
  if (e.type === 'draw') {
    ctx.strokeStyle = e.color
    ctx.lineWidth = e.width
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.beginPath()
    e.points.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)))
    // A tap is a dot.
    const [first] = e.points
    if (first && e.points.length === 1) ctx.lineTo(first.x, first.y)
    ctx.stroke()
  } else if (e.type === 'box') {
    ctx.strokeStyle = e.color
    ctx.lineWidth = e.width
    ctx.lineJoin = 'round'
    ctx.strokeRect(e.box.x, e.box.y, e.box.width, e.box.height)
  } else if (e.type === 'label') {
    ctx.fillStyle = e.color
    ctx.font = fontOf(e)
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(e.text, e.x, e.y)
  }
  ctx.restore()
}

/** The photo with all changes, on a canvas of its own. */
export function render(photo: ImageBitmap, edits: Edit[]): Canvas {
  let canvas = blank(photo)
  contextOf(canvas).drawImage(photo, 0, 0)
  for (const e of edits) {
    if (e.type === 'filter') applyFilter(contextOf(canvas), e.name, photo)
    else if (e.type === 'rotate') {
      const next = blank({ width: canvas.height, height: canvas.width })
      const ctx = contextOf(next)
      ctx.translate(next.width, 0)
      ctx.rotate(Math.PI / 2)
      ctx.drawImage(canvas, 0, 0)
      canvas = next
    } else if (e.type === 'crop') {
      const next = blank(e.box)
      contextOf(next).drawImage(canvas, -e.box.x, -e.box.y)
      canvas = next
    } else drawEdit(contextOf(canvas), e)
  }
  return canvas
}

/** Kinds that can be read and drawn again. A GIF would lose its movement. */
const EDITABLE = ['image/jpeg', 'image/png', 'image/webp', 'image/avif', 'image/bmp']
export const canEdit = (file: File): boolean => EDITABLE.includes(file.type)

/** What the changed photo is saved as: a photo stays small, the rest stays sharp. */
export function savedAs(file: { name: string; type: string }): { name: string; type: string } {
  if (file.type === 'image/jpeg') return { name: file.name, type: file.type }
  const jpeg = file.type === 'image/avif'
  const base = file.name.replace(/\.[^.]*$/, '') || 'photo'
  return { name: `${base}.${jpeg ? 'jpg' : 'png'}`, type: jpeg ? 'image/jpeg' : 'image/png' }
}

/**
 * Makes the file with all changes in it, smaller when it does not go out in HD. Without either it
 * is the file itself.
 */
export async function bake(
  file: File,
  edits: Edit[],
  hd = true,
): Promise<{ file: File; size?: Size }> {
  if (edits.length === 0 && (hd || !canEdit(file))) return { file }
  const photo = await createImageBitmap(file)
  try {
    const full = sizeAfter(photo, edits)
    const shrink = !hd && hasHd(full)
    if (edits.length === 0 && !shrink) return { file }
    let canvas = render(photo, edits)
    if (shrink) {
      const next = blank(smaller(full))
      const ctx = contextOf(next)
      ctx.imageSmoothingQuality = 'high'
      ctx.drawImage(canvas, 0, 0, next.width, next.height)
      canvas = next
    }
    const { name, type } = savedAs(file)
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, type, 0.92))
    if (!blob) throw new Error('The photo could not be made')
    // Made smaller only to save data, so never send more than there was.
    if (edits.length === 0 && blob.size >= file.size) return { file }
    return {
      file: new File([blob], name, { type }),
      size: { width: canvas.width, height: canvas.height },
    }
  } finally {
    photo.close()
  }
}
