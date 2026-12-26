import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { useDismiss } from '@/hooks/useDismiss'
import { usePhone } from '@/hooks/useNarrow'
import { EDGE, menuSide } from '@/lib/menuSide'
import { safeArea } from '@/lib/safeArea'
import { BottomSheet } from './BottomSheet'

interface TriggerProps {
  'aria-expanded': boolean
  /** On a phone it is a real dialog. The menu beside the button is a group of buttons, not a menu. */
  'aria-haspopup': 'dialog' | undefined
  onClick: () => void
}

interface Props {
  trigger: (props: TriggerProps, open: boolean) => ReactNode
  children: (close: () => void) => ReactNode
  side?: 'top' | 'bottom'
  align?: 'start' | 'end'
  label: string
  className?: string
}

/** The buttons of a menu that can be used now; styles hide some of them. */
const buttons = (menu: HTMLElement | null): HTMLElement[] =>
  [...(menu?.querySelectorAll<HTMLElement>('button:not(:disabled)') ?? [])].filter(
    (button) => button.getClientRects().length > 0,
  )

/** A button with a small menu. Arrow keys move between items, Escape returns focus. It opens
 * on the other side when there is no room, so it never ends up outside the window. On a phone it
 * comes up from the bottom. */
export function Popover({
  trigger,
  children,
  side = 'bottom',
  align = 'end',
  label,
  className,
}: Props) {
  const [open, setOpen] = useState(false)
  const [placed, setPlaced] = useState<{
    side: 'top' | 'bottom'
    align: 'start' | 'end'
    maxHeight?: number
  }>({ side, align })
  const phone = usePhone()
  const root = useRef<HTMLSpanElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const close = useCallback(() => {
    setOpen(false)
    if (menu.current?.contains(document.activeElement))
      root.current?.querySelector('button')?.focus()
  }, [])
  useDismiss(root, open && !phone, close)

  useLayoutEffect(() => {
    if (!open || !menu.current || !root.current) return
    const box = menu.current.getBoundingClientRect()
    const anchor = root.current.getBoundingClientRect()
    const safe = safeArea()
    let nextAlign = align
    if (align === 'end' && box.left < safe.left + EDGE) nextAlign = 'start'
    if (align === 'start' && box.right > window.innerWidth - safe.right - EDGE) nextAlign = 'end'
    setPlaced({
      ...menuSide(side, menu.current.scrollHeight, anchor, window.innerHeight, safe),
      align: nextAlign,
    })
  }, [open, side, align])

  useEffect(() => {
    if (open) buttons(menu.current)[0]?.focus({ preventScroll: true })
  }, [open])

  const onKeyDown = (event: React.KeyboardEvent): void => {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
    event.preventDefault()
    const items = buttons(menu.current)
    const index = items.indexOf(document.activeElement as HTMLElement)
    const next =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? items.length - 1
          : (index + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length
    items[next]?.focus()
  }

  return (
    <span className="popover" ref={root}>
      {trigger(
        {
          'aria-expanded': open,
          'aria-haspopup': phone ? 'dialog' : undefined,
          onClick: () => {
            setPlaced({ side, align })
            setOpen((o) => !o)
          },
        },
        open,
      )}
      {open && phone && (
        <BottomSheet label={label} className={className} onClose={close}>
          {children(close)}
        </BottomSheet>
      )}
      {open && !phone && (
        <div
          ref={menu}
          role="group"
          aria-label={label}
          className={`menu ${placed.side} ${placed.align} ${className ?? ''}`}
          style={placed.maxHeight ? { maxHeight: placed.maxHeight, overflowY: 'auto' } : undefined}
          onKeyDown={onKeyDown}
        >
          {children(close)}
        </div>
      )}
    </span>
  )
}
