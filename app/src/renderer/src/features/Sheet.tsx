import { useEffect, useRef, type ReactNode } from 'react'
import { trapTab } from '@/lib/focusTrap'
import { isTouch } from '@/lib/screen'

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

  return (
    <>
      <div className="sheet-scrim" onClick={onClose} aria-hidden="true" />
      <div
        className="sheet"
        ref={root}
        tabIndex={-1}
        role="dialog"
        aria-label={label}
        onKeyDown={(event) => trapTab(event, root.current)}
      >
        {children}
      </div>
    </>
  )
}
