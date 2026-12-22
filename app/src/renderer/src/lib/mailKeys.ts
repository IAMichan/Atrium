import { keysOf, showCombo } from './hotkeys'

export type MailKey =
  | 'next'
  | 'previous'
  | 'open'
  | 'archive'
  | 'trash'
  | 'junk'
  | 'reply'
  | 'replyAll'
  | 'forward'
  | 'unread'
  | 'star'
  | 'select'
  | 'compose'
  | 'search'
  | 'inbox'

/** Keys that chats have too follow what the person chose there; the others are fixed. */
const SHARED = {
  next: 'next',
  previous: 'previous',
  archive: 'archive',
  reply: 'reply',
  unread: 'unread',
  select: 'select',
  newChat: 'compose',
  find: 'search',
} as const

const FIXED: Record<string, MailKey> = {
  arrowdown: 'next',
  arrowup: 'previous',
  enter: 'open',
  o: 'open',
  '#': 'trash',
  delete: 'trash',
  '!': 'junk',
  a: 'replyAll',
  f: 'forward',
  s: 'star',
  c: 'compose',
  '/': 'search',
}

/** How long "g" waits for the second key. */
const SEQUENCE_MS = 1200

/**
 * What a key does in the mail screen. `before` is the combination that came before it and how long
 * ago, for "g then i".
 */
export function mailKeyOf(
  combo: string,
  custom: Record<string, string>,
  before: { combo: string; ago: number } | null = null,
): MailKey | null {
  if (before?.combo === 'g' && before.ago < SEQUENCE_MS) return combo === 'i' ? 'inbox' : null
  for (const [id, action] of Object.entries(SHARED)) {
    if (keysOf(id as keyof typeof SHARED, custom) === combo) return action
  }
  return FIXED[combo] ?? null
}

const SHOWN: Partial<Record<MailKey, string>> = {
  trash: '#',
  junk: '!',
  replyAll: 'a',
  forward: 'f',
  star: 's',
  compose: 'c',
  search: '/',
  open: 'enter',
}

export function showMailKey(action: MailKey, custom: Record<string, string>): string {
  if (action === 'inbox') return 'G I'
  const fixed = SHOWN[action]
  if (fixed) return showCombo(fixed)
  const id = Object.entries(SHARED).find(([, a]) => a === action)?.[0]
  return id ? showCombo(keysOf(id as keyof typeof SHARED, custom)) : ''
}
