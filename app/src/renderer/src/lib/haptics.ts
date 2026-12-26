/**
 * Small ticks that you feel in a phone. Android has the Vibration API. Safari does not: there the
 * only thing that ticks is a switch (`<input type="checkbox" switch>`). Up to iOS 26.4 a script may
 * click its label; from 26.5 only a finger can, so there taps tick (components/Tick.tsx) and
 * swipes do not.
 */
const TICK_MS = 8
/** Two firmer ones: that did not work. */
const ERROR_MS = [16, 70, 16]
const SWITCH_ID = 'haptic-switch'

let allowed = true
const watchers = new Set<() => void>()

/** The setting; the store passes it on, so this file does not need the store. */
export function allowHaptics(on: boolean): void {
  if (on === allowed) return
  allowed = on
  for (const tell of watchers) tell()
}

/** The setting for components (useSyncExternalStore). */
export const hapticsAllowed = (): boolean => allowed
export function watchAllowed(tell: () => void): () => void {
  watchers.add(tell)
  return () => watchers.delete(tell)
}

/** How this device can tick, null when it cannot. An iPad has no motor. */
export function hapticsBy(): 'vibrate' | 'switch' | null {
  if (typeof navigator === 'undefined' || typeof matchMedia === 'undefined') return null
  if (/iPhone/.test(navigator.userAgent ?? '')) return 'switch'
  // Chrome on a computer has the function too, without anything that moves.
  return 'vibrate' in navigator && matchMedia('(pointer: coarse)').matches ? 'vibrate' : null
}

/** The switch that the labels belong to. It has to be drawn to tick, so it is only transparent. */
export function hapticSwitch(): string {
  if (!document.getElementById(SWITCH_ID)) {
    const input = document.createElement('input')
    input.type = 'checkbox'
    input.id = SWITCH_ID
    input.className = 'haptic-switch'
    input.setAttribute('switch', '')
    input.setAttribute('aria-hidden', 'true')
    // The click that a label passes on is not one of the page.
    input.addEventListener('click', (event) => event.stopPropagation())
    // The message field keeps the focus, and with it the keyboard.
    input.addEventListener('focus', (event) => {
      if (event.relatedTarget instanceof HTMLElement)
        event.relatedTarget.focus({ preventScroll: true })
      else input.blur()
    })
    const label = document.createElement('label')
    label.htmlFor = SWITCH_ID
    label.hidden = true
    label.addEventListener('click', (event) => event.stopPropagation())
    document.body.append(input, label)
  }
  return SWITCH_ID
}

/** One tick, now: something was chosen or changed, or letting go counts from here. */
export const haptic = (): void => play(TICK_MS)

/** That did not work. An iPhone has only the one tick. */
export const hapticError = (): void => play(ERROR_MS)

function play(pattern: number | number[]): void {
  const by = allowed ? hapticsBy() : null
  if (by === 'vibrate') navigator.vibrate(pattern)
  else if (by === 'switch')
    document.querySelector<HTMLElement>(`label[hidden][for="${hapticSwitch()}"]`)?.click()
}

/**
 * For the end of a swipe that already ticked on the way. An iPhone that lets a script tick often
 * only does so once the finger is up.
 */
export function hapticOnRelease(): void {
  if (hapticsBy() === 'switch') haptic()
}

/** What shows a choice or a state. What only opens something says so, and does not tick. */
const CHOICE = `:is([aria-pressed], [aria-checked], [role='tab'],
  input[type='checkbox'], input[type='radio']):not([aria-haspopup])`

/** Android: a tap on a choice, or on a button with a <Tick /> in it. */
export function watchTicks(root: Document = document): void {
  root.addEventListener(
    'click',
    (event) => {
      if (!allowed || hapticsBy() !== 'vibrate') return
      const tapped = (event.target as Element | null)?.closest?.('button, [role], input')
      if (tapped?.matches(CHOICE) || tapped?.querySelector(':scope > .tick')) haptic()
    },
    true,
  )
}
