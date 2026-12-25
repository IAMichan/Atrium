const FOCUSABLE = [
  'a[href]',
  'button:not(:disabled)',
  'input:not(:disabled):not([type="hidden"])',
  'textarea:not(:disabled)',
  'select:not(:disabled)',
  '[tabindex]',
].join(',')

/** What Tab can reach in here, in order: not what is hidden, and of a list with arrow keys only the one item. */
export function tabStops(root: HTMLElement): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
    (el) => el.tabIndex >= 0 && el.getClientRects().length > 0,
  )
}

/** Where Tab must go to stay in the panel, or null when the browser already does the right thing. */
export function tabTarget<T>(
  stops: readonly T[],
  root: T,
  active: T | null,
  inside: boolean,
  back: boolean,
): T | null {
  const first = stops[0]
  const last = stops[stops.length - 1]
  if (first === undefined || last === undefined) return root
  if (back) return !inside || active === root || active === first ? last : null
  return !inside || active === last ? first : null
}

/** Keeps Tab inside a panel over the page. The panel itself needs a tabindex, for when it has nothing to focus. */
export function trapTab(
  event: { key: string; shiftKey: boolean; target: EventTarget; preventDefault: () => void },
  root: HTMLElement | null,
): void {
  if (event.key !== 'Tab' || !root) return
  // React also brings the keys of a panel that was opened from this one; that one keeps its own.
  const from = event.target as HTMLElement
  if (!root.contains(from) && from.closest('[aria-modal="true"]')) return
  const active = document.activeElement as HTMLElement | null
  const target = tabTarget(tabStops(root), root, active, root.contains(active), event.shiftKey)
  if (!target) return
  event.preventDefault()
  target.focus()
}
