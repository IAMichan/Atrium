import { useEffect, useRef, type ReactNode } from 'react'
import { tabStops, trapTab } from '@/lib/focusTrap'

interface Props {
  label: string
  width: number
  onClose: () => void
  children: ReactNode
}

/** Modal layer: traps Tab, closes on Escape or a click outside, gives focus back afterwards. */
export function Dialog({ label, width, onClose, children }: Props) {
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null
    const el = ref.current
    if (el && !el.contains(document.activeElement)) {
      // With nothing to focus the dialog itself takes it, or Escape and Tab would go to the page behind it.
      ;(el.querySelector<HTMLElement>('[data-autofocus]') ?? tabStops(el)[0] ?? el).focus()
    }
    return () => {
      // The opener may be gone (a menu that closed); then the page keeps focus.
      if (before?.isConnected) before.focus({ preventScroll: true })
    }
  }, [])

  const onKeyDown = (event: React.KeyboardEvent): void => {
    if (event.key === 'Escape') {
      event.stopPropagation()
      onClose()
      return
    }
    trapTab(event, ref.current)
  }

  return (
    <div className="scrim" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        ref={ref}
        className="dialog"
        role="dialog"
        aria-modal="true"
        aria-label={label}
        tabIndex={-1}
        style={{ maxWidth: width }}
        onKeyDown={onKeyDown}
      >
        {children}
      </div>
    </div>
  )
}
