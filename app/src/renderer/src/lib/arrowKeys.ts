/** The place an arrow key, Home or End goes to in a row of tabs or choices, or null for another key. */
export function arrowTo(role: string, key: string, at: number, count: number): number | null {
  if (key === 'Home') return 0
  if (key === 'End') return count - 1
  // Tabs lie next to each other: up and down keep scrolling what is under them.
  const step =
    key === 'ArrowRight' || (role === 'radio' && key === 'ArrowDown')
      ? 1
      : key === 'ArrowLeft' || (role === 'radio' && key === 'ArrowUp')
        ? -1
        : 0
  return step === 0 ? null : (at + step + count) % count
}

/**
 * Arrow keys in every list of tabs and every group of choices made of buttons, as a screen reader
 * tells people to use them. A choice is picked at once, like a real radio button. A tab only gets
 * the focus and opens with Enter, because what is in it may still have to load.
 */
export function watchArrowKeys(): void {
  document.addEventListener('keydown', (event) => {
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey)
      return
    const from = event.target
    if (!(from instanceof HTMLButtonElement)) return
    const role = from.getAttribute('role')
    if (role !== 'tab' && role !== 'radio') return
    const group = from.closest(role === 'tab' ? '[role="tablist"]' : '[role="radiogroup"]')
    if (!group) return
    const items = [
      ...group.querySelectorAll<HTMLButtonElement>(`button[role="${role}"]:not(:disabled)`),
    ]
    const to = arrowTo(role, event.key, items.indexOf(from), items.length)
    const next = to === null ? undefined : items[to]
    if (!next) return
    event.preventDefault()
    next.focus()
    if (role === 'radio') next.click()
  })
}
