import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'
import { Avatar } from '@/components/Avatar'
import { displayName } from '@/lib/files'
import { clamp } from './format'

const OPEN_AFTER = 250
/** Long enough to move the mouse from the button into the card. */
const CLOSE_AFTER = 160
const WIDTH = 252
const GAP = 6
const EDGE = 8
const SHOWN = 8

interface Place {
  left: number
  top?: number
  bottom?: number
  maxHeight: number
}

/** What a card is about, and where it stands. */
export interface Hovered<T> {
  value: T
  place: Place
}

/** Above or below the element, on the side with room. Growing never moves it over the element. */
function placeBeside(el: HTMLElement): Place {
  const r = el.getBoundingClientRect()
  const left = clamp(
    r.left + r.width / 2 - WIDTH / 2,
    EDGE,
    Math.max(EDGE, window.innerWidth - WIDTH - EDGE),
  )
  const below = window.innerHeight - r.bottom
  return r.top >= below
    ? { left, bottom: window.innerHeight - r.top + GAP, maxHeight: r.top - GAP - EDGE }
    : { left, top: r.bottom + GAP, maxHeight: below - GAP - EDGE }
}

/** Opens a card while the mouse rests on an element. Fingers and keys use the click instead. */
export function useHoverCard<T>() {
  const [card, setCard] = useState<Hovered<T> | null>(null)
  const timer = useRef<number | undefined>(undefined)
  useEffect(() => () => window.clearTimeout(timer.current), [])

  const close = useCallback(() => {
    window.clearTimeout(timer.current)
    setCard(null)
  }, [])
  const keep = useCallback(() => window.clearTimeout(timer.current), [])
  const leave = useCallback(() => {
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setCard(null), CLOSE_AFTER)
  }, [])
  const enter = (event: ReactPointerEvent<HTMLElement>, value: T): void => {
    if (event.pointerType !== 'mouse' || event.buttons !== 0) return
    const el = event.currentTarget
    window.clearTimeout(timer.current)
    // From one emoji to the next it follows at once.
    timer.current = window.setTimeout(
      () => el.isConnected && setCard({ value, place: placeBeside(el) }),
      card ? 60 : OPEN_AFTER,
    )
  }
  return { card, enter, leave, keep, close }
}

export interface CardPerson {
  id: string
  name: string
  avatar_url?: string
  me?: boolean
  note?: string
}

interface Props {
  place: Place
  head: ReactNode
  people: CardPerson[]
  onKeep: () => void
  onLeave: () => void
  onClose: () => void
  /** Opens the full list. */
  onAll: () => void
}

/** Faces and names beside what you point at. It takes no focus, so typing just goes on. */
export function HoverCard({ place, head, people, onKeep, onLeave, onClose, onAll }: Props) {
  const panel = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const onOutside = (event: Event): void => {
      if (!panel.current?.contains(event.target as Node)) onClose()
    }
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') onClose()
    }
    document.addEventListener('pointerdown', onOutside, true)
    document.addEventListener('scroll', onOutside, true)
    document.addEventListener('keydown', onKey, true)
    window.addEventListener('blur', onClose)
    window.addEventListener('resize', onClose)
    return () => {
      document.removeEventListener('pointerdown', onOutside, true)
      document.removeEventListener('scroll', onOutside, true)
      document.removeEventListener('keydown', onKey, true)
      window.removeEventListener('blur', onClose)
      window.removeEventListener('resize', onClose)
    }
  }, [onClose])
  const shown = useMemo(() => people.slice(0, SHOWN), [people])

  return createPortal(
    <div
      ref={panel}
      className="float hover-card"
      style={{ ...place, width: WIDTH }}
      // The mouse is the only way in; a screen reader gets the names from the button itself.
      aria-hidden="true"
      onPointerEnter={onKeep}
      onPointerLeave={onLeave}
      // A portal sends its events to the message too, which has gestures of its own.
      onDoubleClick={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
    >
      <div className="hover-head">{head}</div>
      <ul className="hover-people">
        {shown.map((p) => (
          <li key={p.id}>
            <Avatar name={p.name} seed={p.id} url={p.avatar_url} size={24} />
            <span className="truncate">
              {p.me ? 'You' : <bdi>{displayName(p.name) || 'Unknown'}</bdi>}
            </span>
            {p.note && <time>{p.note}</time>}
          </li>
        ))}
      </ul>
      {people.length > shown.length && (
        <button
          type="button"
          tabIndex={-1}
          className="hover-all"
          onClick={() => {
            onClose()
            onAll()
          }}
        >
          Show all {people.length}
        </button>
      )}
    </div>,
    document.body,
  )
}
