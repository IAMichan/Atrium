import { useRef } from 'react'
import { applyAppearance, INBOX_WIDTH } from '@/lib/appearance'
import { useStore } from '@/store'

const fit = (width: number): number =>
  Math.round(Math.min(INBOX_WIDTH.max, Math.max(INBOX_WIDTH.min, width)))

/**
 * The edge between the list and the chat: drag it, or use the arrow keys, to make the list wider or
 * narrower. A double click brings back the normal width. The width is only stored when you let go.
 */
export function InboxEdge() {
  const width = useStore((s) => fit(s.prefs.inboxWidth))
  const from = useRef<{ x: number; width: number; next: number } | null>(null)
  const { setPref } = useStore.getState()

  const show = (next: number): void => {
    const root = document.documentElement
    root.dataset.inboxWidth = 'custom'
    root.style.setProperty('--inbox-width', `${next}px`)
  }
  const stop = (event: React.PointerEvent, keep: boolean): void => {
    const drag = from.current
    if (!drag) return
    from.current = null
    delete document.documentElement.dataset.resizing
    event.currentTarget.releasePointerCapture?.(event.pointerId)
    if (keep && drag.next !== width) return setPref('inboxWidth', drag.next)
    applyAppearance(useStore.getState().prefs)
  }

  return (
    <div
      className="inbox-edge"
      role="separator"
      aria-orientation="vertical"
      aria-label="Width of the list"
      aria-valuenow={width}
      aria-valuemin={INBOX_WIDTH.min}
      aria-valuemax={INBOX_WIDTH.max}
      tabIndex={0}
      title="Drag to make the list wider. Double-click for the normal width."
      onPointerDown={(e) => {
        if (e.button !== 0) return
        e.preventDefault()
        e.currentTarget.setPointerCapture(e.pointerId)
        // What it is on the screen: a small window shows less than what was chosen.
        const now = e.currentTarget.parentElement?.getBoundingClientRect().width ?? width
        from.current = { x: e.clientX, width: now, next: width }
        document.documentElement.dataset.resizing = ''
      }}
      onPointerMove={(e) => {
        const drag = from.current
        if (!drag) return
        const moved = e.clientX - drag.x
        if (!moved && drag.next === width) return
        drag.next = fit(drag.width + moved)
        show(drag.next)
      }}
      onPointerUp={(e) => stop(e, true)}
      onPointerCancel={(e) => stop(e, false)}
      onDoubleClick={() => setPref('inboxWidth', INBOX_WIDTH.normal)}
      onKeyDown={(e) => {
        const step = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0
        if (!step || e.altKey || e.ctrlKey || e.metaKey) return
        e.preventDefault()
        e.stopPropagation()
        setPref('inboxWidth', fit(width + step * INBOX_WIDTH.step))
      }}
    />
  )
}
