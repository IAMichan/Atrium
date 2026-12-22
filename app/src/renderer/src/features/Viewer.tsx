import {
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Forward,
  MessageSquare,
  Minus,
  Play,
  Plus,
  X,
} from 'lucide-react'
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type WheelEvent as ReactWheelEvent,
} from 'react'
import { Avatar } from '@/components/Avatar'
import { formatClock, formatDayLabel } from '@/lib/time'
import { useStore } from '@/store'
import { clamp } from './thread-parts/format'
import { copyPicture, isPicture, saveAttachments, srcOf } from './thread-parts/save'

const MIN_ZOOM = 1
const MAX_ZOOM = 6
const SPEEDS = [1, 1.5, 2]
const FOCUSABLE = 'button:not(:disabled), a[href], video[controls], [tabindex="0"]'
const THUMB_WINDOW = 30

interface View {
  scale: number
  x: number
  y: number
}
const FIT: View = { scale: 1, x: 0, y: 0 }

export function Viewer() {
  const lightbox = useStore((s) => s.lightbox)
  const [index, setIndex] = useState(lightbox?.index ?? 0)
  const [source, setSource] = useState(lightbox)
  // A new lightbox (opened from elsewhere) starts at its own index.
  if (lightbox !== source) {
    setSource(lightbox)
    setIndex(lightbox?.index ?? 0)
  }
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null
    ref.current?.focus()
    return () => {
      if (before?.isConnected) before.focus({ preventScroll: true })
    }
  }, [])

  const items = useMemo(() => lightbox?.items ?? [], [lightbox])
  const count = items.length
  const at = clamp(index, 0, Math.max(0, count - 1))
  const item = items[at]

  // Neighbours load in the background so the arrows feel instant.
  useEffect(() => {
    for (const offset of [1, -1, 2]) {
      const near = items[at + offset]
      if (near?.attachment.kind === 'image') new Image().src = srcOf(near.attachment)
    }
  }, [items, at])

  const close = (): void => useStore.getState().setLightbox(null)
  const go = useCallback(
    (delta: number) => setIndex((i) => clamp(i + delta, 0, Math.max(0, count - 1))),
    [count],
  )

  if (!item) return null
  const { attachment, message } = item
  const video = attachment.kind === 'video'
  const name = attachment.name || (video ? 'Video' : 'Photo')
  const sender = message.sender.is_me ? 'You' : message.sender.name

  const onKeyDown = (event: ReactKeyboardEvent): void => {
    if (event.key === 'Tab') {
      const nodes = [...(ref.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])]
      const first = nodes[0]
      const last = nodes.at(-1)
      if (
        event.shiftKey &&
        (document.activeElement === first || document.activeElement === ref.current)
      ) {
        event.preventDefault()
        last?.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first?.focus()
      }
      return
    }
    // Space and the arrows belong to the video controls while they have focus.
    if ((event.target as HTMLElement).tagName === 'VIDEO' && event.key !== 'Escape') return
    if (event.key === 'ArrowLeft') {
      event.preventDefault()
      go(-1)
    } else if (event.key === 'ArrowRight') {
      event.preventDefault()
      go(1)
    }
  }

  const forward = (): void => {
    close()
    useStore.getState().openDialog({ type: 'forward', message })
  }
  const showInChat = (): void => {
    close()
    void useStore.getState().openMessage(message)
  }

  return (
    <div
      ref={ref}
      className="lightbox"
      role="dialog"
      aria-modal="true"
      aria-label={`${name}, ${at + 1} of ${count}`}
      tabIndex={-1}
      onKeyDown={onKeyDown}
    >
      <header className="lightbox-bar">
        <Avatar
          name={message.sender.name}
          seed={message.sender.id}
          url={message.sender.avatar_url}
          size={32}
        />
        <div className="lightbox-who">
          <b className="truncate">{sender}</b>
          <span className="truncate">
            {formatDayLabel(message.timestamp, Date.now())}, {formatClock(message.timestamp)}
            {count > 1 && ` · ${at + 1} of ${count}`}
          </span>
        </div>
        <div className="lightbox-tools">
          {isPicture(attachment) && (
            <button
              type="button"
              className="icon-btn"
              aria-label="Copy image"
              title="Copy image"
              onClick={() => void copyPicture(attachment)}
            >
              <Copy size={18} />
            </button>
          )}
          <button
            type="button"
            className="icon-btn"
            aria-label="Save"
            title="Save"
            onClick={() => void saveAttachments([attachment])}
          >
            <Download size={18} />
          </button>
          {message.status !== 'pending' && message.status !== 'failed' && (
            <button
              type="button"
              className="icon-btn"
              aria-label="Forward"
              title="Forward"
              onClick={forward}
            >
              <Forward size={18} />
            </button>
          )}
          <button
            type="button"
            className="icon-btn"
            aria-label="Show in chat"
            title="Show in chat"
            onClick={showInChat}
          >
            <MessageSquare size={18} />
          </button>
          <button
            type="button"
            className="icon-btn"
            aria-label="Close"
            title="Close"
            onClick={close}
          >
            <X size={18} />
          </button>
        </div>
      </header>

      {video ? (
        <VideoStage key={attachment.id} src={srcOf(attachment)} name={name} />
      ) : (
        <ImageStage key={attachment.id} src={srcOf(attachment)} name={name} onBackdrop={close} />
      )}

      {at > 0 && (
        <button
          type="button"
          className="lightbox-nav prev"
          aria-label="Previous"
          onClick={() => go(-1)}
        >
          <ChevronLeft size={24} />
        </button>
      )}
      {at < count - 1 && (
        <button type="button" className="lightbox-nav next" aria-label="Next" onClick={() => go(1)}>
          <ChevronRight size={24} />
        </button>
      )}

      {message.text && <p className="lightbox-caption">{message.text}</p>}

      {count > 1 && (
        <div className="lightbox-thumbs" role="group" aria-label="All photos and videos">
          {items.map((it, i) =>
            Math.abs(i - at) > THUMB_WINDOW ? null : (
              <Thumb
                key={`${it.message.id}:${it.attachment.id}`}
                item={it}
                current={i === at}
                onPick={() => setIndex(i)}
              />
            ),
          )}
        </div>
      )}
    </div>
  )
}

function Thumb({
  item,
  current,
  onPick,
}: {
  item: { attachment: { kind: string; url: string; name: string } }
  current: boolean
  onPick: () => void
}) {
  const ref = useRef<HTMLButtonElement>(null)
  useLayoutEffect(() => {
    if (current) ref.current?.scrollIntoView({ block: 'nearest', inline: 'center' })
  }, [current])
  const a = item.attachment
  return (
    <button
      ref={ref}
      type="button"
      className="thumb"
      aria-label={a.name || 'Photo'}
      aria-current={current || undefined}
      onClick={onPick}
    >
      {a.kind === 'video' ? (
        <span className="thumb-video">
          <Play size={14} fill="currentColor" aria-hidden="true" />
        </span>
      ) : (
        <img src={srcOf(a)} alt="" loading="lazy" draggable={false} />
      )}
    </button>
  )
}

function ImageStage({
  src,
  name,
  onBackdrop,
}: {
  src: string
  name: string
  onBackdrop: () => void
}) {
  const [view, setView] = useState<View>(FIT)
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading')
  const stage = useRef<HTMLDivElement>(null)
  const drag = useRef<{ x: number; y: number; from: View; moved: boolean } | null>(null)

  /** Zooms towards a point so what is under the cursor stays under it. */
  const zoomTo = useCallback((next: number, point?: { x: number; y: number }) => {
    setView((v) => {
      const scale = clamp(next, MIN_ZOOM, MAX_ZOOM)
      if (scale === MIN_ZOOM) return FIT
      const box = stage.current?.getBoundingClientRect()
      const cx = box ? box.left + box.width / 2 : 0
      const cy = box ? box.top + box.height / 2 : 0
      const px = point ? point.x - cx : 0
      const py = point ? point.y - cy : 0
      const ratio = scale / v.scale
      return { scale, x: px - (px - v.x) * ratio, y: py - (py - v.y) * ratio }
    })
  }, [])

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.ctrlKey || event.metaKey || event.altKey) return
      if (event.key === '+' || event.key === '=') zoomTo(view.scale * 1.4)
      else if (event.key === '-' || event.key === '_') zoomTo(view.scale / 1.4)
      else if (event.key === '0') setView(FIT)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [view.scale, zoomTo])

  const onWheel = (event: ReactWheelEvent): void => {
    zoomTo(view.scale * Math.exp(-event.deltaY * 0.0015), { x: event.clientX, y: event.clientY })
  }
  const onPointerDown = (event: ReactPointerEvent): void => {
    if (view.scale === 1) return
    event.currentTarget.setPointerCapture(event.pointerId)
    drag.current = { x: event.clientX, y: event.clientY, from: view, moved: false }
  }
  const onPointerMove = (event: ReactPointerEvent): void => {
    const d = drag.current
    if (!d) return
    const dx = event.clientX - d.x
    const dy = event.clientY - d.y
    if (Math.abs(dx) + Math.abs(dy) > 3) d.moved = true
    setView({ ...d.from, x: d.from.x + dx, y: d.from.y + dy })
  }
  const onPointerUp = (): void => {
    drag.current = null
  }

  return (
    <div
      ref={stage}
      className={`lightbox-stage ${view.scale > 1 ? 'zoomed' : ''}`}
      onWheel={onWheel}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onClick={(e) => e.target === e.currentTarget && !drag.current && onBackdrop()}
    >
      {state === 'loading' && (
        <span className="spinner lightbox-spin" role="status" aria-label="Loading" />
      )}
      {state === 'error' ? (
        <p className="lightbox-error">This photo could not be loaded.</p>
      ) : (
        <img
          src={src}
          alt={name}
          draggable={false}
          style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})` }}
          onLoad={() => setState('ready')}
          onError={() => setState('error')}
          onDoubleClick={(e) =>
            view.scale > 1 ? setView(FIT) : zoomTo(2.5, { x: e.clientX, y: e.clientY })
          }
        />
      )}
      {state === 'ready' && (
        <div className="lightbox-zoom">
          <button
            type="button"
            aria-label="Zoom out"
            disabled={view.scale <= MIN_ZOOM}
            onClick={() => zoomTo(view.scale / 1.4)}
          >
            <Minus size={16} />
          </button>
          <button
            type="button"
            className="zoom-level"
            aria-label="Fit to window"
            disabled={view.scale === 1}
            onClick={() => setView(FIT)}
          >
            {Math.round(view.scale * 100)}%
          </button>
          <button
            type="button"
            aria-label="Zoom in"
            disabled={view.scale >= MAX_ZOOM}
            onClick={() => zoomTo(view.scale * 1.4)}
          >
            <Plus size={16} />
          </button>
        </div>
      )}
    </div>
  )
}

function VideoStage({ src, name }: { src: string; name: string }) {
  const video = useRef<HTMLVideoElement>(null)
  const [speed, setSpeed] = useState(0)
  const [failed, setFailed] = useState(false)
  const next = (): void => {
    const i = (speed + 1) % SPEEDS.length
    setSpeed(i)
    if (video.current) video.current.playbackRate = SPEEDS[i] ?? 1
  }
  return (
    <div className="lightbox-stage">
      {failed ? (
        <p className="lightbox-error">This video could not be played.</p>
      ) : (
        <video
          ref={video}
          src={src}
          aria-label={name}
          controls
          autoPlay
          playsInline
          onError={() => setFailed(true)}
        />
      )}
      {!failed && (
        <div className="lightbox-zoom">
          <button
            type="button"
            className="zoom-level"
            aria-label={`Speed ${SPEEDS[speed]}x, change`}
            onClick={next}
          >
            {SPEEDS[speed]}x
          </button>
        </div>
      )}
    </div>
  )
}
