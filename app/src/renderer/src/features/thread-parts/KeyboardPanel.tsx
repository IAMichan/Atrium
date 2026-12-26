import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { usePullDown } from '@/hooks/usePullDown'
import { useStore } from '@/store'

/** The keyboard takes a moment to come up. The panel waits for it, or the field would drop first. */
const KEYBOARD_MS = 500

/** What you can add, or GIFs and stickers. */
export type PanelKind = 'add' | 'gif'

/**
 * A panel in the place of the on-screen keyboard. Its button opens it and then brings the keyboard
 * back. A tap anywhere else, Escape and the Back button close it.
 */
export function useKeyboardPanel(available: boolean) {
  const [shown, setShown] = useState<PanelKind | null>(null)
  const [leaving, setLeaving] = useState(false)
  const [was, setWas] = useState(available)
  const close = useCallback(() => {
    setShown(null)
    setLeaving(false)
  }, [])
  if (was !== available) {
    setWas(available)
    close()
  }

  useEffect(() => {
    if (!shown) return
    if (leaving) {
      const timer = setTimeout(close, KEYBOARD_MS)
      return () => clearTimeout(timer)
    }
    useStore.setState({ sheet: close })
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return
      event.stopPropagation()
      close()
    }
    // On the way down: after the tap the icon in the button is another one.
    const onClick = (event: MouseEvent): void => {
      const target = event.target as Element
      // The field has the focus by now, so there the panel already makes room for the keyboard.
      if (!target.closest('.add-panel, .panel-btn, textarea[data-composer]')) close()
    }
    document.addEventListener('keydown', onKey, true)
    document.addEventListener('click', onClick, true)
    return () => {
      document.removeEventListener('keydown', onKey, true)
      document.removeEventListener('click', onClick, true)
      if (useStore.getState().sheet === close) useStore.setState({ sheet: null })
    }
  }, [shown, leaving, close])

  return {
    /** The panel that has the place of the keyboard: its button is the way back to that. */
    open: leaving ? null : shown,
    shown,
    show: (kind: PanelKind) => {
      setShown(kind)
      setLeaving(false)
    },
    close,
    /** The field got the focus: the keyboard comes. */
    leave: () => setLeaving(shown !== null),
  }
}

export function KeyboardPanel(props: {
  label: string
  /** Takes the whole screen, for a field with the keyboard below it. */
  full?: boolean
  /** Can be pulled up, or tapped on its grip, to show more. */
  grows?: boolean
  onClose: () => void
  children: ReactNode
}) {
  const panel = useRef<HTMLDivElement>(null)
  const [high, setHigh] = useState(false)
  const grip = usePullDown(
    panel,
    props.onClose,
    props.grows ? { high, onChange: setHigh } : undefined,
  )
  return (
    <div
      className={`add-panel ${props.grows ? 'grows' : ''} ${high ? 'high' : ''} ${props.full ? 'full' : ''}`}
      ref={panel}
      role="group"
      aria-label={props.label}
    >
      {!props.full &&
        (props.grows ? (
          <button
            type="button"
            className="bottom-sheet-grip"
            aria-label={high ? 'Make smaller' : 'Make larger'}
            {...grip}
          />
        ) : (
          <div className="bottom-sheet-grip" aria-hidden="true" {...grip} />
        ))}
      {props.children}
    </div>
  )
}
