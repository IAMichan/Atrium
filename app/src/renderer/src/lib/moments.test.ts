import { describe, expect, it } from 'vitest'
import type { Message } from '@/api/types'
import { message } from '@/testing/fixtures'
import { findMoments, gist } from './moments'
import { buildTimeline } from './timeline'

const MIN = 60_000
const START = new Date(2026, 5, 10, 9).getTime()
const moments = (messages: Message[]) =>
  findMoments(
    buildTimeline(messages, {
      now: START,
      separateNetworks: false,
      groupChatIds: new Set(),
    }),
  )
/** Messages at the given minutes. */
const at = (...minutes: number[]): Message[] =>
  minutes.map((m) => message(`m${m}`, { timestamp: START + m * MIN, text: `ok ${m}` }))

describe('findMoments', () => {
  it('starts one after every long pause and points at the right row', () => {
    const list = at(0, 1, 60, 61, 62, 200)
    const found = moments(list)
    expect(found.map((m) => m.id)).toEqual(['m0', 'm60', 'm200'])
    expect(found[1]).toMatchObject({
      title: 'Sanne: ok 60',
      preview: 'Sanne: ok 61',
      at: START + 60 * MIN,
    })
    const items = buildTimeline(list, {
      now: START,
      separateNetworks: false,
      groupChatIds: new Set(),
    })
    expect(items[found[1]?.index ?? -1]?.id).toBe('m60')
  })

  it('names who answers', () => {
    const answer = message('b', {
      timestamp: START + MIN,
      text: 'yes',
      sender: { id: 'me', name: 'Alex', is_me: true },
    })
    expect(moments([...at(0), answer])[0]?.preview).toBe('You: yes')
  })

  it('keeps the talks with the most in them when there are many', () => {
    const minutes = Array.from({ length: 60 }, (_, i) => [0, 1, 2].map((n) => i * 40 + n)).flat()
    const found = moments(at(...minutes, 2363, 2364, 2365, 2366))
    expect(found).toHaveLength(24)
    expect(found.at(-1)).toMatchObject({ id: 'm2360', count: 7 })
    expect(found.map((m) => m.index)).toEqual([...found.map((m) => m.index)].sort((a, b) => a - b))
  })

  it('does not join talks over a word that is always there', () => {
    const list = [0, 1, 60, 61, 200, 201].map((m) =>
      message(`m${m}`, { timestamp: START + m * MIN, text: 'the project again' }),
    )
    expect(moments(list).map((m) => m.id)).toEqual(['m0', 'm60', 'm200'])
  })

  it('has nothing for an empty chat', () => expect(moments([])).toEqual([]))
})

describe('gist', () => {
  it('says what a message without text is', () => {
    const photo = { id: 'a', kind: 'image', mime: 'image/jpeg', name: 'x.jpg', url: '/x' } as const
    expect(gist(message('1', { text: '', attachments: [photo, photo] }))).toBe('Photo and 1 more')
    expect(gist(message('1', { deleted: true }))).toBe('Message deleted')
  })
})
