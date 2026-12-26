import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import { isComposing } from '@/lib/keys'
import {
  boxOf,
  dragBox,
  drawEdit,
  FONT,
  fontOf,
  labelAt,
  lineWidth,
  render,
  sizeAfter,
  textSize,
  type Box,
  type Edit,
  type Label,
  type Point,
  type Size,
  type Step,
} from './edits'

export type Tool = 'crop' | 'draw' | 'text' | 'box' | 'blur'

interface Props {
  photo: ImageBitmap
  edits: Edit[]
  tool: Tool | null
  color: string
  step: Step
  /** The part to keep while cropping. */
  crop: Box | null
  onCrop: (box: Box) => void
  onChange: (edits: Edit[]) => void
}

const SIDES = ['n', 'e', 's', 'w', 'ne', 'se', 'sw', 'nw']
/** The smallest crop and the size of a tap, on the screen. */
const LEAST_CROP = 32
const TAP = 4

/** How large the photo is on the screen: as large as fits, never larger than it is. */
function useFit(size: Size): [(el: HTMLElement | null) => void, number] {
  const [room, setRoom] = useState<Size | null>(null)
  const observer = useRef<ResizeObserver | null>(null)
  const ref = useCallback((el: HTMLElement | null) => {
    observer.current?.disconnect()
    if (!el) return
    observer.current = new ResizeObserver(([entry]) => {
      if (entry) setRoom({ width: entry.contentRect.width, height: entry.contentRect.height })
    })
    observer.current.observe(el)
  }, [])
  const scale = room ? Math.min(1, room.width / size.width, room.height / size.height) : 0
  return [ref, scale]
}

/** The photo with its changes, and the pointer that makes new ones. */
export function PhotoEditor(props: Props) {
  const { photo, edits, tool, color, step, crop, onCrop, onChange } = props
  const size = sizeAfter(photo, edits)
  const [area, scale] = useFit(size)
  const base = useRef<HTMLCanvasElement>(null)
  /** What is being drawn or moved right now, so the photo itself is not drawn again each time. */
  const top = useRef<HTMLCanvasElement>(null)
  const drag = useRef<{ from: Point; edit: Edit | null; moving: number | null } | null>(null)
  const [moving, setMoving] = useState<number | null>(null)
  const [writing, setWriting] = useState<(Point & { text: string }) | null>(null)

  useLayoutEffect(() => {
    const el = base.current
    if (!el) return
    const done = render(
      photo,
      edits.filter((_, i) => i !== moving),
    )
    el.width = done.width
    el.height = done.height
    el.getContext('2d')?.drawImage(done, 0, 0)
  }, [photo, edits, moving])

  const show = (edit: Edit | null): void => {
    const ctx = top.current?.getContext('2d')
    if (!ctx) return
    ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height)
    if (!edit) return
    if (edit.type !== 'blur') return drawEdit(ctx, edit)
    ctx.save()
    ctx.fillStyle = 'rgba(128, 128, 128, 0.6)'
    ctx.fillRect(edit.box.x, edit.box.y, edit.box.width, edit.box.height)
    ctx.restore()
  }

  const at = (event: ReactPointerEvent): Point => {
    const r = (top.current as HTMLCanvasElement).getBoundingClientRect()
    return {
      x: ((event.clientX - r.left) * size.width) / r.width,
      y: ((event.clientY - r.top) * size.height) / r.height,
    }
  }
  const labelUnder = (point: Point): number | null => {
    const ctx = top.current?.getContext('2d')
    if (!ctx) return null
    return labelAt(edits, point, (l) => {
      ctx.font = fontOf(l)
      return ctx.measureText(l.text).width
    })
  }

  const finishText = (keep: boolean): void => {
    if (!writing) return
    setWriting(null)
    const text = writing.text.trim()
    if (!keep || !text) return
    const label: Label = {
      type: 'label',
      x: writing.x,
      y: writing.y,
      text,
      color,
      size: textSize(size, step),
    }
    onChange([...edits, label])
  }

  const onDown = (event: ReactPointerEvent): void => {
    if (event.button !== 0 || tool === 'crop') return
    // The press that ends typing does nothing else; the field itself closes when it loses the focus.
    if (writing) return
    const from = at(event)
    const free = tool === null || tool === 'text'
    const index = free ? labelUnder(from) : null
    if (index === null && tool === null) return
    // The stage would take it for a swipe.
    event.stopPropagation()
    event.currentTarget.setPointerCapture(event.pointerId)
    const edit = index === null ? next(from, from, null) : (edits[index] ?? null)
    drag.current = { from, edit, moving: index }
    if (index !== null) setMoving(index)
    show(edit)
  }

  function next(from: Point, to: Point, last: Edit | null): Edit | null {
    const width = lineWidth(size, step)
    if (tool === 'draw')
      return {
        type: 'draw',
        points: last?.type === 'draw' ? [...last.points, to] : [to],
        color,
        width,
      }
    if (tool === 'box') return { type: 'box', box: boxOf(from, to, size), color, width }
    if (tool === 'blur') return { type: 'blur', box: boxOf(from, to, size) }
    return null
  }

  const onMove = (event: ReactPointerEvent): void => {
    const d = drag.current
    if (!d) {
      const over = (tool === null || tool === 'text') && !writing && labelUnder(at(event)) !== null
      event.currentTarget.toggleAttribute('data-over', over)
      return
    }
    const to = at(event)
    if (d.moving === null) d.edit = next(d.from, to, d.edit)
    else {
      const label = edits[d.moving] as Label
      d.edit = { ...label, x: label.x + to.x - d.from.x, y: label.y + to.y - d.from.y }
    }
    show(d.edit)
  }

  const onUp = (event: ReactPointerEvent): void => {
    const d = drag.current
    drag.current = null
    if (!d) return
    show(null)
    setMoving(null)
    if (event.type === 'pointercancel') return
    const to = at(event)
    const far = Math.hypot(to.x - d.from.x, to.y - d.from.y) * scale > TAP
    const { edit } = d
    if (d.moving !== null) {
      if (edit && far) onChange(edits.map((e, i) => (i === d.moving ? edit : e)))
    } else if (tool === 'text') setWriting({ ...d.from, text: '' })
    else if (edit && (edit.type === 'draw' || far)) onChange([...edits, edit])
  }

  const fontPx = textSize(size, step) * scale
  return (
    <div className="photo-area" ref={area}>
      <div
        className="photo-canvas"
        style={{ width: size.width * scale, height: size.height * scale }}
      >
        <canvas ref={base} role="img" aria-label="Photo" />
        <canvas
          ref={top}
          className="photo-top"
          width={size.width}
          height={size.height}
          data-tool={tool ?? undefined}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onUp}
        />
        {writing && (
          <input
            className="photo-text"
            aria-label="Text on the photo"
            // Opened by a press on the photo, to type at that spot.
            autoFocus
            value={writing.text}
            size={Math.max(2, writing.text.length + 1)}
            style={{
              left: writing.x * scale,
              top: writing.y * scale,
              color,
              fontFamily: FONT,
              fontSize: fontPx,
            }}
            onChange={(e) => setWriting({ ...writing, text: e.target.value })}
            onBlur={() => finishText(true)}
            onKeyDown={(e) => {
              if (isComposing(e.nativeEvent)) return
              if (e.key !== 'Enter' && e.key !== 'Escape') return
              e.preventDefault()
              e.stopPropagation()
              finishText(e.key === 'Enter')
            }}
          />
        )}
        {tool === 'crop' && crop && (
          <CropFrame box={crop} size={size} scale={scale} onChange={onCrop} />
        )}
      </div>
    </div>
  )
}

function CropFrame(props: { box: Box; size: Size; scale: number; onChange: (box: Box) => void }) {
  const { box, size, scale, onChange } = props
  const drag = useRef<{ side: string; x: number; y: number; box: Box } | null>(null)
  const onDown = (event: ReactPointerEvent): void => {
    if (event.button !== 0) return
    const side = (event.target as HTMLElement).dataset.side ?? 'move'
    event.currentTarget.setPointerCapture(event.pointerId)
    drag.current = { side, x: event.clientX, y: event.clientY, box }
  }
  const onMove = (event: ReactPointerEvent): void => {
    const d = drag.current
    if (!d) return
    const by = { x: (event.clientX - d.x) / scale, y: (event.clientY - d.y) / scale }
    onChange(dragBox(d.box, d.side, by, size, LEAST_CROP / scale))
  }
  const end = (): void => {
    drag.current = null
  }
  return (
    <div className="photo-crop">
      <div
        className="photo-crop-frame"
        style={{
          left: box.x * scale,
          top: box.y * scale,
          width: box.width * scale,
          height: box.height * scale,
        }}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={end}
        onPointerCancel={end}
      >
        {SIDES.map((side) => (
          <i key={side} data-side={side} />
        ))}
      </div>
    </div>
  )
}

/** Reads the photo once; null while it loads, false when it cannot be read. */
export function usePhoto(file: File | null): ImageBitmap | null | false {
  const [photo, setPhoto] = useState<{ file: File; bitmap: ImageBitmap | false } | null>(null)
  useEffect(() => {
    if (!file) return
    let alive = true
    let made: ImageBitmap | null = null
    createImageBitmap(file).then(
      (bitmap) => {
        if (!alive) return bitmap.close()
        made = bitmap
        setPhoto({ file, bitmap })
      },
      () => alive && setPhoto({ file, bitmap: false }),
    )
    return () => {
      alive = false
      made?.close()
    }
  }, [file])
  return photo && photo.file === file ? photo.bitmap : null
}
