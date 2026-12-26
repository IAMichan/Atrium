import { useRef, type PointerEvent, type RefObject } from 'react'
import { flushSync } from 'react-dom'
import { haptic } from '@/lib/haptics'
import { placeAfterPull } from '@/lib/panelPull'

/** A finger that moves less than this taps. */
const TAP = 6
const SETTLE_MS = 220

export interface PullSize {
  high: boolean
  onChange: (high: boolean) => void
}

/**
 * For the grip of a panel at the bottom: the panel follows the finger, and closes when let go.
 * With `size` it can also be pulled up. Its styles then say how low (`min-height`) and how high
 * (`max-height`) it goes.
 */
export function usePullDown(
  panel: RefObject<HTMLElement | null>,
  onClose: () => void,
  size?: PullSize,
) {
  const pull = useRef<{
    y: number
    at: number
    start: number
    low: number
    high: number
  } | null>(null)
  const pulled = useRef(false)

  const move = (down: number): void => {
    const from = pull.current
    const el = panel.current
    if (!from || !el) return
    const height = from.start - down
    if (size) el.style.height = `${Math.max(from.low, height)}px`
    el.style.translate = height < from.low ? `0 ${from.low - height}px` : 'none'
  }

  /** From where the finger left it to its place. */
  const settle = (high: boolean): void => {
    const el = panel.current
    if (!el) return
    const from = el.offsetHeight
    if (size && size.high !== high) flushSync(() => size.onChange(high))
    el.style.height = ''
    el.style.translate = 'none'
    const to = el.offsetHeight
    if (from === to || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    el.animate(
      { height: [`${from}px`, `${to}px`] },
      { duration: SETTLE_MS, easing: 'cubic-bezier(0.2, 0, 0, 1)' },
    )
  }

  return {
    onPointerDown: (event: PointerEvent): void => {
      const el = panel.current
      if (!el) return
      const start = el.offsetHeight
      const style = getComputedStyle(el)
      const low = size ? parseFloat(style.minHeight) || start : start
      const high = size ? Math.max(low, parseFloat(style.maxHeight) || start) : start
      pull.current = { y: event.clientY, at: event.timeStamp, start, low, high }
      pulled.current = false
      event.currentTarget.setPointerCapture(event.pointerId)
    },
    onPointerMove: (event: PointerEvent): void => {
      if (!pull.current) return
      const down = event.clientY - pull.current.y
      if (Math.abs(down) > TAP) pulled.current = true
      move(down)
    },
    onPointerUp: (event: PointerEvent): void => {
      const from = pull.current
      if (!from) return
      pull.current = null
      // A tap is for onClick.
      if (size && !pulled.current) return settle(size.high)
      const place = placeAfterPull({
        ...from,
        down: event.clientY - from.y,
        ms: event.timeStamp - from.at,
      })
      if (place === 'closed' || (size && size.high !== (place === 'high'))) haptic()
      if (place === 'closed') onClose()
      else settle(place === 'high')
    },
    onPointerCancel: (): void => {
      pull.current = null
      settle(!!size?.high)
    },
    onClick: (): void => {
      // The click that ends a pull is not a tap. One of a keyboard or screen reader is.
      if (size && !pulled.current) settle(!size.high)
      pulled.current = false
    },
  }
}
