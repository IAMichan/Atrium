import type { Message } from '@/api/types'
import { displayName } from './files'

export const T3_MAX = 8_000

interface Input {
  /** What the person wants done, on top. */
  ask: string
  chat: string
  network: string
  messages: Message[]
  /** Paths of the files, by message ID. */
  files: Record<string, string[]>
  time: (ts: number) => string
  words: { from: (chat: string, network: string) => string; left: string; note: string; me: string }
}

const quote = (text: string): string =>
  text
    .split('\n')
    .map((line) => `> ${line}`.trimEnd())
    .join('\n')

/**
 * The text for an agent: the question, then the messages as quotes with who and when. When it does
 * not fit, the oldest messages go first.
 */
export function t3Prompt({ ask, chat, network, messages, files, time, words }: Input): string {
  const blocks = messages.flatMap((m) => {
    const paths = files[m.id] ?? []
    const body = [m.deleted ? '' : m.text.trim(), ...paths].filter(Boolean).join('\n')
    if (!body) return []
    const who = m.sender.is_me ? words.me : displayName(m.sender.name)
    return [quote(`**${who}**, ${time(m.timestamp)}\n${body}`)]
  })
  const head = [ask.trim(), words.from(displayName(chat), network)].filter(Boolean).join('\n\n')
  const build = (list: string[], cut: boolean): string =>
    [head, ...(cut ? [words.left] : []), ...list, words.note].join('\n\n')
  let list = blocks
  let text = build(list, false)
  while (text.length > T3_MAX && list.length > 1) {
    list = list.slice(1)
    text = build(list, true)
  }
  if (text.length > T3_MAX) text = `${text.slice(0, T3_MAX - 1).trimEnd()}…`
  return text
}
