import { formatShortcut, hasMod, isMac } from './keys'

export interface HotkeyDef {
  id: string
  label: string
  keys: string
  group: 'Move around' | 'Tidy up' | 'Write' | 'App'
}

/** Every shortcut the user can change. Single letters only work outside text fields. */
export const HOTKEYS = [
  { id: 'palette', label: 'Search or run a command', keys: 'mod+k', group: 'Move around' },
  { id: 'find', label: 'Search in this chat', keys: 'mod+f', group: 'Move around' },
  { id: 'next', label: 'Next chat', keys: 'j', group: 'Move around' },
  { id: 'previous', label: 'Previous chat', keys: 'k', group: 'Move around' },
  { id: 'nextUnread', label: 'Next unread chat', keys: 'mod+shift+u', group: 'Move around' },
  { id: 'back', label: 'Back', keys: 'alt+arrowleft', group: 'Move around' },
  { id: 'forward', label: 'Forward', keys: 'alt+arrowright', group: 'Move around' },
  { id: 'newChat', label: 'New chat', keys: 'mod+n', group: 'Write' },
  { id: 'reply', label: 'Write a message', keys: 'r', group: 'Write' },
  { id: 'attach', label: 'Attach a file', keys: 'mod+o', group: 'Write' },
  { id: 'voice', label: 'Record a voice message', keys: 'mod+shift+r', group: 'Write' },
  { id: 'select', label: 'Select chat', keys: 'x', group: 'Tidy up' },
  { id: 'archive', label: 'Archive', keys: 'e', group: 'Tidy up' },
  { id: 'later', label: 'Remind me later', keys: 'h', group: 'Tidy up' },
  { id: 'unread', label: 'Mark as unread', keys: 'u', group: 'Tidy up' },
  { id: 'pin', label: 'Pin or unpin', keys: 'p', group: 'Tidy up' },
  { id: 'mute', label: 'Mute or unmute', keys: 'm', group: 'Tidy up' },
  { id: 'low', label: 'Low priority', keys: 'y', group: 'Tidy up' },
  { id: 'labels', label: 'Labels', keys: 'l', group: 'Tidy up' },
  { id: 'merge', label: 'Merge with another contact', keys: 'mod+m', group: 'Tidy up' },
  { id: 'handsfree', label: 'Talk to Atrium', keys: 'mod+shift+space', group: 'App' },
  { id: 'incognito', label: 'Read privately', keys: 'mod+shift+i', group: 'App' },
  { id: 'panel', label: 'Show or hide details', keys: 'mod+i', group: 'App' },
  { id: 'bookmarks', label: 'Saved messages', keys: 'mod+shift+b', group: 'Move around' },
  { id: 'reminders', label: 'Reminders', keys: 'mod+shift+h', group: 'Move around' },
  { id: 'theme', label: 'Switch light and dark', keys: 'mod+shift+d', group: 'App' },
  { id: 'settings', label: 'Settings', keys: 'mod+,', group: 'App' },
  { id: 'zoomIn', label: 'Larger text', keys: 'mod+=', group: 'App' },
  { id: 'zoomOut', label: 'Smaller text', keys: 'mod+-', group: 'App' },
  { id: 'zoomReset', label: 'Normal text size', keys: 'mod+0', group: 'App' },
] as const satisfies readonly HotkeyDef[]

export type HotkeyId = (typeof HOTKEYS)[number]['id']

/** "mod+shift+k" for a key press, or null for a modifier on its own. */
export function comboOf(event: KeyboardEvent): string | null {
  const key = event.key.toLowerCase()
  if (['control', 'shift', 'alt', 'meta', 'dead', 'process'].includes(key)) return null
  const parts = [
    hasMod(event) && 'mod',
    isMac && event.ctrlKey && 'ctrl',
    event.altKey && 'alt',
    // Characters such as "?" already carry their shift.
    event.shiftKey && (key.length > 1 || /[a-z0-9]/.test(key) || hasMod(event)) && 'shift',
    key === ' ' ? 'space' : key === '+' ? 'plus' : key,
  ]
  return parts.filter(Boolean).join('+')
}

export function keysOf(id: HotkeyId, custom: Record<string, string>): string {
  return custom[id] ?? HOTKEYS.find((h) => h.id === id)?.keys ?? ''
}

export function findHotkey(combo: string, custom: Record<string, string>): HotkeyId | null {
  return HOTKEYS.find((h) => keysOf(h.id, custom) === combo)?.id ?? null
}

const NAMES: Record<string, string> = {
  arrowleft: '←',
  arrowright: '→',
  arrowup: '↑',
  arrowdown: '↓',
  space: 'Space',
  plus: '+',
  enter: 'Enter',
  escape: 'Esc',
}

export function showCombo(combo: string): string {
  if (!combo) return ''
  return formatShortcut(
    combo.split('+').map((p) => NAMES[p] ?? (p.length === 1 ? p.toUpperCase() : p)),
  )
}

/** The same combination in the notation of Electron's global shortcuts. */
export function toAccelerator(combo: string): string {
  const map: Record<string, string> = {
    mod: 'CommandOrControl',
    ctrl: 'Control',
    alt: 'Alt',
    shift: 'Shift',
    space: 'Space',
    plus: 'Plus',
    arrowleft: 'Left',
    arrowright: 'Right',
    arrowup: 'Up',
    arrowdown: 'Down',
  }
  return combo
    .split('+')
    .map(
      (p) => map[p] ?? (p.length === 1 ? p.toUpperCase() : p.charAt(0).toUpperCase() + p.slice(1)),
    )
    .join('+')
}
