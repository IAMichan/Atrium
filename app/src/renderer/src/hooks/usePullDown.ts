import { useRef, type PointerEvent, type RefObject } from 'react'

/** This far down, or a flick, closes it. */
const CLOSE_AT = 90
const FLICK = 0.5

/** For the grip of a panel at the bottom: the panel follows the finger, and closes when let go. */
export function usePullDown(panel: RefObject<HTMLElement | null>, onClose: () => void) {
  const pull = useRef<{ y: number; at: number } | null>(null)
  const move = (y: number): void => {
    panel.current?.style.setProperty('translate', y > 0 ? `0 ${y}px` : 'none')
  }
  return {
    onPointerDown: (event: PointerEvent): void => {
      pull.current = { y: event.clientY, at: event.timeStamp }
      event.currentTarget.setPointerCapture(event.pointerId)
    },
    onPointerMove: (event: PointerEvent): void => {
      if (pull.current) move(event.clientY - pull.current.y)
    },
    onPointerUp: (event: PointerEvent): void => {
      if (!pull.current) return
      const far = event.clientY - pull.current.y
      const speed = far / Math.max(1, event.timeStamp - pull.current.at)
      pull.current = null
      if (far > CLOSE_AT || (far > 24 && speed > FLICK)) onClose()
      else move(0)
    },
    onPointerCancel: (): void => {
      pull.current = null
      move(0)
    },
  }
}
