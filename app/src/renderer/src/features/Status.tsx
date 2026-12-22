import { ChevronLeft, ChevronRight, ImageOff, Pause, Play, X } from 'lucide-react'
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react'
import { useShallow } from 'zustand/react/shallow'
import type { Attachment, Message } from '@/api/types'
import { Avatar } from '@/components/Avatar'
import { NetworkBadge } from '@/components/NetworkBadge'
import { useNow } from '@/hooks/useNow'
import { avatarColor } from '@/lib/colors'
import { displayName } from '@/lib/files'
import { groupStatuses, isStatusChat, type StatusGroup } from '@/lib/status'
import { formatRelative } from '@/lib/time'
import { useStore } from '@/store'
import { srcOf } from './thread-parts/save'

const SHOW_MS = 5000
const RING = 26
const GHOSTS = 12

/** Everyone's updates of the last day, newest state of the store. */
export function useStatusGroups(): StatusGroup[] {
  const lists = useStore(
    useShallow((s) =>
      Object.values(s.chats)
        .filter(isStatusChat)
        .map((c) => s.messages[c.id]),
    ),
  )
  const seen = useStore((s) => s.statusSeen)
  const now = useNow()
  return useMemo(
    () =>
      groupStatuses(
        lists.flatMap((l) => l ?? []),
        seen,
        now,
      ),
    [lists, seen, now],
  )
}

const mediaOf = (m: Message): Attachment | undefined =>
  m.attachments.find((a) => !a.state && (a.kind === 'image' || a.kind === 'video'))

const paper = (senderId: string): CSSProperties =>
  ({ '--paper': avatarColor(senderId) }) as CSSProperties

export function StatusPage() {
  const groups = useStatusGroups()
  const busy = useStore((s) => s.statusBusy)
  const [openId, setOpenId] = useState<string | null>(null)
  // The order at the moment of opening: looking at someone must not reshuffle who comes next.
  const [order, setOrder] = useState<string[]>([])

  useEffect(() => {
    void useStore
      .getState()
      .loadStatuses()
      .catch(() => useStore.getState().showToast('Could not load the updates', { tone: 'error' }))
  }, [])

  const open = (id: string): void => {
    setOrder(groups.map((g) => g.id))
    setOpenId(id)
  }
  const fresh = groups.filter((g) => g.isMe || g.firstNew >= 0)
  const seen = groups.filter((g) => !g.isMe && g.firstNew < 0)
  const current = groups.find((g) => g.id === openId)
  const step = (delta: 1 | -1): void => {
    const next = order[order.indexOf(openId ?? '') + delta]
    setOpenId(next && groups.some((g) => g.id === next) ? next : null)
  }

  return (
    <main className="page status-page scroll">
      <div className="status-body">
        <header>
          <div className="status-title">
            <h1>Status</h1>
            <div role="status">
              {busy && (
                <span className="status-search">
                  <SearchRing />
                  Looking for new stories…
                </span>
              )}
            </div>
          </div>
          <p>
            WhatsApp updates and Instagram stories from the last 24 hours. Nobody is told that you
            looked at theirs.
          </p>
        </header>
        {groups.length === 0 && busy && <GhostTiles />}
        {groups.length === 0 && !busy && (
          <div className="empty">
            <h2>No updates right now</h2>
            <p>When a contact posts a status, it shows up here and not between your chats.</p>
          </div>
        )}
        {fresh.length > 0 && <Tiles groups={fresh} onOpen={open} />}
        {seen.length > 0 && (
          <section>
            <h2>Seen</h2>
            <Tiles groups={seen} onOpen={open} />
          </section>
        )}
      </div>
      {current && (
        <StatusViewer
          key={current.id}
          group={current}
          onStep={step}
          onClose={() => setOpenId(null)}
        />
      )}
    </main>
  )
}

/** The ring around a photo, turning while there is nothing to put in it yet. */
function SearchRing() {
  return (
    <svg className="search-ring" viewBox={`0 0 ${RING * 2} ${RING * 2}`} aria-hidden="true">
      <circle cx={RING} cy={RING} r={RING - 3} pathLength={100} />
    </svg>
  )
}

/** The page as it will look, while the first updates are on their way. */
function GhostTiles() {
  return (
    <ul className="status-tiles ghosts" aria-hidden="true">
      {Array.from({ length: GHOSTS }, (_, i) => (
        <li key={i} className="status-ghost" style={{ '--i': i } as CSSProperties}>
          <span className="status-ring">
            <SearchRing />
          </span>
          <span className="ghost-name" />
          <span className="ghost-time" />
        </li>
      ))}
    </ul>
  )
}

function Tiles({ groups, onOpen }: { groups: StatusGroup[]; onOpen: (id: string) => void }) {
  const now = useNow()
  return (
    <ul className="status-tiles">
      {groups.map((g) => {
        const last = g.items[g.items.length - 1] as Message
        const media = mediaOf(last)
        return (
          <li key={g.id}>
            <button
              type="button"
              className="status-tile"
              style={paper(g.id)}
              aria-label={`${displayName(g.name)}, ${g.items.length} ${g.items.length === 1 ? 'update' : 'updates'}, ${g.firstNew >= 0 ? 'new' : 'seen'}`}
              onClick={() => onOpen(g.id)}
            >
              {media?.kind === 'image' && (
                <img
                  src={srcOf(media, 200)}
                  alt=""
                  loading="lazy"
                  draggable={false}
                  onError={(event) => (event.currentTarget.hidden = true)}
                />
              )}
              {media?.kind === 'video' && (
                <video src={`${srcOf(media)}#t=0.1`} preload="metadata" muted playsInline />
              )}
              {!media && <span className="status-words">{displayName(last.text)}</span>}
              <Ring group={g} />
              <span className={media ? 'status-name on-media' : 'status-name'}>
                <b className="truncate">
                  <bdi>{displayName(g.name)}</bdi>
                </b>
                <span>
                  <NetworkBadge id={g.network} size={14} /> {formatRelative(g.latestAt, now)}
                </span>
              </span>
            </button>
          </li>
        )
      })}
    </ul>
  )
}

/** The photo with a ring in parts, one per update; new ones carry the accent. */
function Ring({ group }: { group: StatusGroup }) {
  const count = Math.min(group.items.length, 20)
  const length = 2 * Math.PI * (RING - 2)
  const gap = count > 1 ? Math.min(5, length / count / 3) : 0
  const part = length / count - gap
  const newFrom = group.firstNew < 0 ? count : count - (group.items.length - group.firstNew)
  return (
    <span className="status-ring">
      <Avatar name={group.name} seed={group.id} url={group.avatarUrl} size={40} />
      <svg viewBox={`0 0 ${RING * 2} ${RING * 2}`} aria-hidden="true">
        {Array.from({ length: count }, (_, i) => (
          <circle
            key={i}
            cx={RING}
            cy={RING}
            r={RING - 2}
            className={i >= newFrom ? 'new' : undefined}
            strokeDasharray={`${part} ${length - part}`}
            strokeDashoffset={-(i * (part + gap))}
          />
        ))}
      </svg>
    </span>
  )
}

function StatusViewer({
  group,
  onStep,
  onClose,
}: {
  group: StatusGroup
  onStep: (delta: 1 | -1) => void
  onClose: () => void
}) {
  const [index, setIndex] = useState(() => Math.max(0, group.firstNew))
  const [paused, setPaused] = useState(false)
  const [ready, setReady] = useState(false)
  const [broken, setBroken] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const bar = useRef<HTMLElement>(null)
  const video = useRef<HTMLVideoElement>(null)
  const now = useNow()
  const item = group.items[Math.min(index, group.items.length - 1)] as Message
  const media = mediaOf(item)
  const calm = useMemo(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches, [])

  const go = useCallback(
    (delta: 1 | -1) => {
      const next = index + delta
      if (next < 0 || next >= group.items.length) {
        onStep(delta)
        return
      }
      setReady(false)
      setBroken(false)
      setIndex(next)
    },
    [index, group.items.length, onStep],
  )
  const latestGo = useRef(go)
  useEffect(() => {
    latestGo.current = go
  }, [go])

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null
    root.current?.focus()
    return () => {
      if (before?.isConnected) before.focus({ preventScroll: true })
    }
  }, [])

  useEffect(() => {
    if (!group.isMe) useStore.getState().seeStatus(group.id, item.timestamp)
  }, [group.id, group.isMe, item.timestamp])

  // Neighbours load ahead, so the next one is there at once.
  useEffect(() => {
    const next = group.items[index + 1]
    const near = next && mediaOf(next)
    if (near?.kind === 'image') new Image().src = srcOf(near)
  }, [group.items, index])

  // The bar follows the clock (or the video) and moves on at the end. With reduced motion, or
  // when it is paused, you go on yourself.
  const isVideo = media?.kind === 'video' && !broken
  const started = !media || ready || broken
  useEffect(() => {
    if (paused || calm || !started) return
    let frame = 0
    let elapsed = Number(bar.current?.dataset.elapsed ?? 0)
    let last = performance.now()
    const tick = (t: number): void => {
      const el = video.current
      elapsed += t - last
      last = t
      const done =
        isVideo && el ? (el.duration ? el.currentTime / el.duration : 0) : elapsed / SHOW_MS
      if (bar.current) {
        bar.current.style.transform = `scaleX(${Math.min(1, done)})`
        bar.current.dataset.elapsed = String(elapsed)
      }
      if (isVideo ? el?.ended : done >= 1) latestGo.current(1)
      else frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [index, paused, calm, started, isVideo])

  useEffect(() => {
    if (paused) video.current?.pause()
    else void video.current?.play().catch(() => undefined)
  }, [paused, index])

  const onKeyDown = (event: ReactKeyboardEvent): void => {
    const act = {
      ArrowRight: () => go(1),
      ArrowLeft: () => go(-1),
      Escape: onClose,
      ' ': () => setPaused((p) => !p),
    }[event.key]
    if (event.key === ' ' && (event.target as HTMLElement).tagName === 'BUTTON') return
    if (act) {
      event.preventDefault()
      act()
    } else if (event.key === 'Tab') {
      const nodes = [...(root.current?.querySelectorAll<HTMLElement>('button') ?? [])]
      const edge = event.shiftKey ? nodes[0] : nodes.at(-1)
      if (document.activeElement !== edge && document.activeElement !== root.current) return
      event.preventDefault()
      ;(event.shiftKey ? nodes.at(-1) : nodes[0])?.focus()
    }
  }

  return (
    <div
      ref={root}
      className="lightbox status-viewer"
      role="dialog"
      aria-modal="true"
      aria-label={`Status of ${displayName(group.name)}, ${index + 1} of ${group.items.length}`}
      tabIndex={-1}
      style={paper(group.id)}
      onKeyDown={onKeyDown}
      onClick={(event) => event.target === event.currentTarget && onClose()}
    >
      <button
        type="button"
        className="lightbox-nav prev"
        aria-label="Previous"
        onClick={() => go(-1)}
      >
        <ChevronLeft size={24} />
      </button>
      <div className="status-frame">
        <div className="status-bars" aria-hidden="true">
          {group.items.map((m, i) => (
            <span key={m.id} data-done={i < index || (calm && i === index)}>
              {i === index && !calm && <i key={index} ref={bar} />}
            </span>
          ))}
        </div>
        <div className="status-who">
          <Avatar name={group.name} seed={group.id} url={group.avatarUrl} size={32} />
          <b className="truncate">
            <bdi>{displayName(group.name)}</bdi>
          </b>
          <span>{formatRelative(item.timestamp, now)}</span>
          {!calm && (
            <button
              type="button"
              className="icon-btn"
              aria-label={paused ? 'Play' : 'Pause'}
              onClick={() => setPaused((p) => !p)}
            >
              {paused ? <Play size={17} /> : <Pause size={17} />}
            </button>
          )}
          <button type="button" className="icon-btn" aria-label="Close" onClick={onClose}>
            <X size={18} />
          </button>
        </div>
        {broken ? (
          <p className="status-text small">
            <ImageOff size={22} aria-hidden="true" /> This update is no longer available.
          </p>
        ) : media?.kind === 'image' ? (
          <img
            key={media.id}
            src={srcOf(media)}
            alt={item.text || 'Photo'}
            draggable={false}
            onLoad={() => setReady(true)}
            onError={() => setBroken(true)}
          />
        ) : media ? (
          <video
            key={media.id}
            ref={video}
            src={srcOf(media)}
            autoPlay
            playsInline
            onCanPlay={() => setReady(true)}
            onError={() => setBroken(true)}
          />
        ) : (
          <p className="status-text">{displayName(item.text) || 'This update cannot be shown.'}</p>
        )}
        {media && item.text && <p className="status-caption">{displayName(item.text)}</p>}
      </div>
      <button type="button" className="lightbox-nav next" aria-label="Next" onClick={() => go(1)}>
        <ChevronRight size={24} />
      </button>
    </div>
  )
}
