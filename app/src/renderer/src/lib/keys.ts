export const isMac =
  typeof navigator !== 'undefined' &&
  /mac|iphone|ipad/i.test(navigator.platform || navigator.userAgent)

/** True when the platform's primary modifier (Cmd on macOS, Ctrl elsewhere) is held. */
export function hasMod(event: Pick<KeyboardEvent, 'metaKey' | 'ctrlKey'>): boolean {
  return isMac ? event.metaKey : event.ctrlKey
}

/** Display string for a shortcut: ["mod","shift","D"] gives "⌘⇧D" or "Ctrl+Shift+D". */
export function formatShortcut(parts: string[]): string {
  const map = isMac
    ? { mod: '⌘', shift: '⇧', alt: '⌥' }
    : { mod: 'Ctrl', shift: 'Shift', alt: 'Alt' }
  const labels = parts.map((p) => map[p as keyof typeof map] ?? p)
  return isMac ? labels.join('') : labels.join('+')
}

export function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  return target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)
}
