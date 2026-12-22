import { describe, expect, it } from 'vitest'
import type { Message } from '@/api/types'
import { T3_MAX, t3Prompt } from './t3prompt'

const msg = (id: string, text: string, over: Partial<Message> = {}): Message =>
  ({
    id,
    text,
    timestamp: 1,
    sender: { id: 's', name: 'Noor', is_me: false },
    attachments: [],
    ...over,
  }) as Message
const words = {
  from: (chat: string, network: string) => `From ${chat} on ${network}:`,
  left: '(older messages left out)',
  note: 'NOTE',
  me: 'Me',
}
const base = {
  ask: 'Fix this',
  chat: 'Noor',
  network: 'WhatsApp',
  files: {},
  time: () => '14:05',
  words,
}

describe('t3Prompt', () => {
  it('puts the question first and quotes every line with who and when', () => {
    const me = msg('b', 'ok', { sender: { id: 'x', name: 'You', is_me: true } } as Partial<Message>)
    expect(t3Prompt({ ...base, messages: [msg('a', 'one\n\ntwo'), me] })).toBe(
      'Fix this\n\nFrom Noor on WhatsApp:\n\n> **Noor**, 14:05\n> one\n>\n> two\n\n> **Me**, 14:05\n> ok\n\nNOTE',
    )
  })
  it('names files by their path and leaves out what has nothing to show', () => {
    const text = t3Prompt({
      ...base,
      ask: ' ',
      messages: [msg('a', ''), msg('b', ''), msg('c', 'gone', { deleted: true })],
      files: { b: ['C:\\tmp\\photo.jpg'] },
    })
    expect(text).toBe('From Noor on WhatsApp:\n\n> **Noor**, 14:05\n> C:\\tmp\\photo.jpg\n\nNOTE')
  })
  it('drops the oldest messages when it does not fit', () => {
    const long = Array.from({ length: 5 }, (_, i) => msg(String(i), `${i}${'x'.repeat(2500)}`))
    const text = t3Prompt({ ...base, messages: long })
    expect(text.length).toBeLessThanOrEqual(T3_MAX)
    expect(text).toContain('older messages left out')
    expect(text).toContain('> 4x')
    expect(text).not.toContain('> 0x')
    expect(
      t3Prompt({ ...base, messages: [msg('a', 'y'.repeat(9000))] }).length,
    ).toBeLessThanOrEqual(T3_MAX)
  })
})
