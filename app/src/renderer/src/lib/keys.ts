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

/**
 * True for a key that belongs to an input method, such as the Enter that picks a Japanese word.
 * Safari sends that Enter after the composition ended; only its key code 229 still tells.
 */
export function isComposing(event: Pick<KeyboardEvent, 'isComposing' | 'keyCode'>): boolean {
  return event.isComposing || event.keyCode === 229
}

export function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  return target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)
}
