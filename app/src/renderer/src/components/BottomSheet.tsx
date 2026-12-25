import { useEffect, useRef, type KeyboardEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { usePullDown } from '@/hooks/usePullDown'
import { trapTab } from '@/lib/focusTrap'
import { useStore } from '@/store'

interface Props {
  label: string
  onClose: () => void
  className?: string
  onKeyDown?: (event: KeyboardEvent) => void
  children: ReactNode
}

/**
 * What a menu is on a phone: a panel from the bottom, where the thumb is. It closes with a tap
 * beside it, by pulling it down, with Escape and with the Back button (`sheet` in the store).
 */
export function BottomSheet({ label, onClose, className = '', onKeyDown, children }: Props) {
  const panel = useRef<HTMLDivElement>(null)
  const close = useRef(onClose)
  useEffect(() => {
    close.current = onClose
  })

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null
    const mine = (): void => close.current()
    useStore.setState({ sheet: mine })
    const onKey = (event: globalThis.KeyboardEvent): void => {
      if (event.key !== 'Escape') return
      event.stopPropagation()
      mine()
    }
    document.addEventListener('keydown', onKey, true)
    // The panel itself: a focused item would look picked, and a field would bring the keyboard.
    panel.current?.focus({ preventScroll: true })
    return () => {
      document.removeEventListener('keydown', onKey, true)
      if (useStore.getState().sheet === mine) useStore.setState({ sheet: null })
      if (before?.isConnected) before.focus({ preventScroll: true })
    }
  }, [])

  const grip = usePullDown(panel, () => close.current())

  return createPortal(
    <div className="bottom-sheet" onContextMenu={(e) => e.preventDefault()}>
      <div className="bottom-sheet-scrim" aria-hidden="true" onClick={() => close.current()} />
      <div
        ref={panel}
        className="bottom-sheet-panel"
        role="dialog"
        aria-modal="true"
        aria-label={label}
        tabIndex={-1}
        onKeyDown={(event) => {
          trapTab(event, panel.current)
          onKeyDown?.(event)
        }}
      >
        <div className="bottom-sheet-grip" aria-hidden="true" {...grip} />
        <div className={`bottom-sheet-body scroll ${className}`}>{children}</div>
      </div>
    </div>,
    document.body,
  )
}
