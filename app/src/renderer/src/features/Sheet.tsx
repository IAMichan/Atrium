import { useEffect, useRef, type KeyboardEvent, type ReactNode } from 'react'
import { isTouch } from '@/lib/screen'

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

/**
 * A panel shown over the conversation in a narrow window: a scrim that closes it on click,
 * focus inside while it is open (Tab stays in it) and focus back where it came from on close.
 * Escape is handled by the shortcut hook.
 */
export function Sheet({
  label,
  onClose,
  children,
}: {
  label: string
  onClose: () => void
  children: ReactNode
}) {
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const before = document.activeElement instanceof HTMLElement ? document.activeElement : null
    // A search or reply field takes focus; otherwise the sheet itself does. With an on-screen
    // keyboard only the field that the sheet is for, or the keyboard would cover the rest.
    const first = root.current?.querySelector<HTMLElement>(
      isTouch() ? '[data-autofocus]' : 'input, textarea',
    )
    ;(first ?? root.current)?.focus({ preventScroll: true })
    return () => {
      if (before && document.contains(before)) before.focus({ preventScroll: true })
    }
  }, [])

  const trap = (event: KeyboardEvent): void => {
    if (event.key !== 'Tab' || !root.current) return
    const items = [...root.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
      (el) => el.offsetParent !== null,
    )
    if (items.length === 0) return
    const head = items[0]
    const tail = items[items.length - 1]
    if (!head || !tail) return
    const active = document.activeElement
    if (event.shiftKey && (active === head || active === root.current)) {
      event.preventDefault()
      tail.focus()
    } else if (!event.shiftKey && active === tail) {
      event.preventDefault()
      head.focus()
    }
  }

  return (
    <>
      <div className="sheet-scrim" onClick={onClose} aria-hidden="true" />
      <div
        className="sheet"
        ref={root}
        tabIndex={-1}
        role="dialog"
        aria-label={label}
        onKeyDown={trap}
      >
        {children}
      </div>
    </>
  )
}
