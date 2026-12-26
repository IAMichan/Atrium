import { haptic } from './haptics'

const DELAY_MS = 550
const SLOP = 10
/** What has a menu of its own under the right mouse button. */
const HAS_MENU = '.row-wrap, .msg, .gif-tile'

/**
 * Safari on a phone or tablet never sends `contextmenu`, so holding a finger on a chat or message
 * would do nothing there. This sends it. Where the browser does it itself, that one counts.
 */
export function watchLongPress(root: Document = document): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined
  let from: { x: number; y: number; id: number } | null = null
  let held = false

  const stop = (): void => {
    clearTimeout(timer)
    from = null
  }
  const down = (event: PointerEvent): void => {
    stop()
    held = false
    const target = event.target as Element | null
    if (event.pointerType !== 'touch' || !event.isPrimary || !target?.closest?.(HAS_MENU)) return
    from = { x: event.clientX, y: event.clientY, id: event.pointerId }
    timer = setTimeout(() => {
      from = null
      held = true
      haptic()
      target.dispatchEvent(
        new MouseEvent('contextmenu', {
          bubbles: true,
          cancelable: true,
          clientX: event.clientX,
          clientY: event.clientY,
        }),
      )
    }, DELAY_MS)
  }
  const move = (event: PointerEvent): void => {
    if (!from || event.pointerId !== from.id) return
    if (Math.hypot(event.clientX - from.x, event.clientY - from.y) > SLOP) stop()
  }
  // Letting go after the menu opened must not also open the chat.
  const click = (event: MouseEvent): void => {
    if (!held) return
    held = false
    event.preventDefault()
    event.stopPropagation()
  }

  const on = { capture: true, passive: true }
  root.addEventListener('pointerdown', down, on)
  root.addEventListener('pointermove', move, on)
  root.addEventListener('pointerup', stop, on)
  root.addEventListener('pointercancel', stop, on)
  root.addEventListener('contextmenu', stop, true)
  root.addEventListener('click', click, true)
  return () => {
    stop()
    root.removeEventListener('pointerdown', down, on)
    root.removeEventListener('pointermove', move, on)
    root.removeEventListener('pointerup', stop, on)
    root.removeEventListener('pointercancel', stop, on)
    root.removeEventListener('contextmenu', stop, true)
    root.removeEventListener('click', click, true)
  }
}
