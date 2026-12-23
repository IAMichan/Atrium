import { describe, expect, it } from 'vitest'
import type { Message } from '@/api/types'
import { chat, message } from '@/testing/fixtures'
import { notificationText } from './notification'

const from = (name: string, patch: Partial<Message> = {}): Message =>
  message('m1', { sender: { id: 'u1', name, is_me: false }, text: 'On my way', ...patch })

describe('notificationText', () => {
  const group = chat('g', { kind: 'group', title: 'Weekend' })

  it('says who wrote in a group', () => {
    expect(notificationText(from('Sanne'), group, true)).toBe('Sanne: On my way')
    const poll = from('Sanne', { text: '', poll: { question: 'When?' } as Message['poll'] })
    expect(notificationText(poll, group, true)).toBe('Sanne: Poll: When?')
  })

  it('keeps the text out when previews are off, but still says who', () => {
    expect(notificationText(from('Sanne'), group, false)).toBe('Sanne: New message')
  })

  it('does not repeat a name that is the title already', () => {
    const dm = chat('d', { kind: 'dm', title: 'Sanne' })
    expect(notificationText(from('Sanne de Vries'), dm, true)).toBe('On my way')
    const channel = chat('n', { kind: 'channel', title: 'News' })
    expect(notificationText(from('News'), channel, true)).toBe('On my way')
  })

  it('leaves out a name that is not known', () => {
    expect(notificationText(from(''), group, true)).toBe('On my way')
  })
})
