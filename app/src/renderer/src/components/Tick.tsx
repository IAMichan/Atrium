import { useSyncExternalStore, type MouseEvent } from 'react'
import { hapticsAllowed, hapticsBy, hapticSwitch, watchAllowed } from '@/lib/haptics'

/**
 * In a button, or in the label of a checkbox: a phone ticks when you tap it. It is for what sends,
 * chooses or changes something, not for what only opens a page or a menu. On an iPhone it lies over the button as the label of
 * a switch, because Safari only ticks when a finger really taps one (lib/haptics.ts).
 */
export function Tick() {
  const on = useSyncExternalStore(watchAllowed, hapticsAllowed)
  const by = on ? hapticsBy() : null
  if (!by) return null
  if (by === 'vibrate') return <span className="tick" hidden />
  return <label className="tick" htmlFor={hapticSwitch()} aria-hidden="true" onClick={passOn} />
}

/**
 * The browser gives the tap to the switch only after this event, and not to the button. So the
 * button gets its click right after that; sooner, and it could be gone before the switch ticks.
 */
function passOn(event: MouseEvent<HTMLLabelElement>): void {
  event.stopPropagation()
  const button = event.currentTarget.closest('button')
  if (!button) {
    const box = event.currentTarget.parentElement?.querySelector('input')
    setTimeout(() => box?.click())
    return
  }
  // Some browsers send the form for this tap as well; by the second click Send can be Record.
  const type = button.type
  button.type = 'button'
  setTimeout(() => {
    button.type = type
    button.click()
  })
}
