import { ArrowDown } from 'lucide-react'
import { useEffect, useRef, type ReactNode, type RefObject } from 'react'
import { NetworkBadge } from '@/components/NetworkBadge'
import { Inbox } from './Inbox'
import { cameraOf, draw, project, smooth, type View } from './scene'

/** What hangs in the air between the arches: a place, and what somebody says there. */
const FLOATING: { id: string; x: number; y: number; z: number; text?: string }[] = [
  { id: 'whatsapp', x: -0.2, y: 1.12, z: 0.5, text: 'Can you bring the good coffee?' },
  { id: 'telegram', x: 0.7, y: 0.42, z: 0.7 },
  { id: 'slack', x: 0.42, y: -0.5, z: 1.0, text: 'Ship it!' },
  { id: 'instagram', x: -0.68, y: 0.05, z: 1.35 },
  { id: 'signal', x: 0.15, y: 1.2, z: 2.1, text: 'I am on the platform' },
  { id: 'discord', x: -0.6, y: 0.5, z: 2.4 },
  { id: 'teams', x: 0.6, y: 0.15, z: 2.8 },
  { id: 'messenger', x: -0.4, y: 0.05, z: 3.3, text: 'Dinner at eight?' },
  { id: 'linkedin', x: 0.45, y: 0.9, z: 3.8 },
]

const calm = (): boolean => window.matchMedia('(prefers-reduced-motion: reduce)').matches

/**
 * From the front door to the courtyard: scrolling walks the visitor through the arches of the logo,
 * past what people say on all those networks, to the one inbox behind them.
 */
export function Walk({
  scroller,
  onPlace,
  children,
}: {
  scroller: RefObject<HTMLDivElement | null>
  /** Whether the visitor is outside, where the header stands on light. */
  onPlace: (outside: boolean) => void
  children: ReactNode
}) {
  const walk = useRef<HTMLElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const words = useRef<HTMLDivElement>(null)
  const air = useRef<HTMLDivElement>(null)
  const place = useRef(onPlace)
  useEffect(() => {
    place.current = onPlace
  }, [onPlace])

  useEffect(() => {
    const [box, view] = [walk.current, scroller.current]
    const g = canvas.current?.getContext('2d', { alpha: false })
    if (!box || !view || !g) return
    const still = calm()
    const root = document.documentElement
    const items = [...(air.current?.children ?? [])] as HTMLElement[]
    const look = { x: 0, y: 0 }
    const now: View = {
      width: 0,
      height: 0,
      walked: 0,
      time: 0,
      lookX: 0,
      lookY: 0,
      night: root.dataset.theme === 'dark',
    }
    let frame = 0
    let last = 0
    let first = true
    let seen = true
    let arrived: boolean | undefined

    const measure = (): void => {
      const stage = g.canvas.parentElement as HTMLElement
      now.width = stage.clientWidth
      now.height = stage.clientHeight
      // More than this nobody sees in soft shapes, and it is a lot of work for a large screen.
      const sharp = Math.min(window.devicePixelRatio || 1, now.width > 1800 ? 1.25 : 1.75)
      g.canvas.width = Math.round(now.width * sharp)
      g.canvas.height = Math.round(now.height * sharp)
      g.setTransform(sharp, 0, 0, sharp, 0, 0)
    }

    const paint = (at: number): void => {
      const passed = Math.min(64, at - last || 16)
      last = at
      const room = box.offsetHeight - now.height
      const goal = still || room <= 0 ? 0 : Math.min(1, Math.max(0, view.scrollTop / room))
      // A wheel goes in jumps, and somebody who walks does not.
      const ease = first ? 1 : 1 - Math.exp(-passed / 110)
      first = false
      now.walked += (goal - now.walked) * ease
      now.lookX += (look.x - now.lookX) * ease * 0.5
      now.lookY += (look.y - now.lookY) * ease * 0.5
      if (!still) now.time = at / 1000
      draw(g, now)

      const c = cameraOf(now)
      if (words.current) {
        // The words are on the wall beside the door, so they pass by with it.
        const near = Math.max(0.2, -c.z)
        const { style } = words.current
        const seenWords = smooth(0.42, 0.8, near)
        style.transformOrigin = `${c.x}px ${c.y}px`
        style.transform = `scale(${1 / near})`
        style.opacity = String(seenWords)
        style.visibility = seenWords < 0.02 ? 'hidden' : 'visible'
      }
      items.forEach((item, i) => {
        const f = FLOATING[i]
        if (!f) return
        const sway = Math.sin(now.time * 0.7 + i * 1.9) * 0.025
        const p = project(c, f.x, f.y + sway, f.z)
        const size = Math.min(2.6, (p.scale / c.unit) * 1.25)
        const shown = smooth(0.3, 0.7, p.far) * (1 - smooth(2.5, 4.2, p.far))
        item.style.opacity = shown.toFixed(3)
        item.style.visibility = shown < 0.01 ? 'hidden' : 'visible'
        item.style.transform = `translate(${p.x}px, ${p.y}px) translate(-50%, -50%) scale(${size})`
      })
      box.toggleAttribute('data-walking', now.walked > 0.02)
      const there = still || now.walked > 0.7
      if (there !== arrived) {
        arrived = there
        box.toggleAttribute('data-arrived', there)
        if (!still) place.current(there)
      }
      if (seen && !still) frame = requestAnimationFrame(paint)
    }
    const again = (): void => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(paint)
    }

    const move = (e: PointerEvent): void => {
      if (e.pointerType !== 'mouse') return
      look.x = (e.clientX / window.innerWidth) * 2 - 1
      look.y = (e.clientY / window.innerHeight) * 2 - 1
    }
    const size = new ResizeObserver(() => {
      measure()
      again()
    })
    size.observe(g.canvas.parentElement as HTMLElement)
    // Further down the page it costs nothing.
    const watch = new IntersectionObserver(([entry]) => {
      seen = !!entry?.isIntersecting
      if (seen) again()
    })
    watch.observe(box)
    const theme = new MutationObserver(() => {
      now.night = root.dataset.theme === 'dark'
      again()
    })
    theme.observe(root, { attributes: true, attributeFilter: ['data-theme'] })
    // Standing still there is no walk to tell where the visitor is.
    const below = (): void => place.current(view.scrollTop > now.height - 60)
    if (still) view.addEventListener('scroll', below, { passive: true })
    else window.addEventListener('pointermove', move, { passive: true })
    return () => {
      cancelAnimationFrame(frame)
      size.disconnect()
      watch.disconnect()
      theme.disconnect()
      view.removeEventListener('scroll', below)
      window.removeEventListener('pointermove', move)
    }
  }, [scroller])

  return (
    <section className="land-walk" ref={walk}>
      <div className="land-stage">
        <div className="land-view">
          <canvas ref={canvas} aria-hidden="true" />
        </div>
        <div className="land-air" ref={air} aria-hidden="true">
          {FLOATING.map((f) => (
            <span key={f.id}>
              <NetworkBadge id={f.id} size={44} brand />
              {f.text && <em>{f.text}</em>}
            </span>
          ))}
        </div>
        <div className="land-words" ref={words}>
          {children}
        </div>
        <p className="land-hint" aria-hidden="true">
          <ArrowDown size={16} />
          Scroll to walk in
        </p>
        <div className="land-arrival">
          <h2>One inbox for all of it.</h2>
          <p>Every chat in one list. You answer here, and it arrives where they are.</p>
          <Inbox />
        </div>
      </div>
    </section>
  )
}
