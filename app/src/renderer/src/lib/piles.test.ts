import { beforeEach, describe, expect, it } from 'vitest'
import { amendPile, dropPile, pilePhoto, pileText, pileUp } from './piles'

describe('the messages in the notification of a chat', () => {
  beforeEach(() => void dropPile('c'))

  it('has the newest first and counts them all', () => {
    expect([1, 2, 3, 4, 5].map((n) => pileUp('c', `m${n}`, `text ${n}`))).toEqual([1, 2, 3, 4, 5])
    expect(pileText('c')).toBe('text 5\ntext 4\ntext 3\ntext 2')
    expect(pileText('c', '❤️')).toBe('❤️\ntext 5\ntext 4\ntext 3')
    expect(pileText('other', '❤️')).toBe('❤️')
  })

  it('starts again after the chat was read', () => {
    pileUp('c', 'm1', 'one')
    dropPile('c')
    expect(pileUp('c', 'm2', 'two')).toBe(1)
    expect(pileText('c')).toBe('two')
  })

  it('follows a message that was edited or taken back', () => {
    pileUp('c', 'm1', 'one')
    pileUp('c', 'm2', 'two')
    amendPile('c', 'm1', 'uno')
    amendPile('c', 'm2', null)
    expect(pileText('c')).toBe('uno')
    expect(pileUp('c', 'm3', 'three')).toBe(2)
  })

  it('keeps the newest photo until it is taken back', () => {
    pileUp('c', 'm1', 'one', '/a')
    pileUp('c', 'm2', 'two', '/b')
    pileUp('c', 'm3', 'do you see it?')
    expect(pilePhoto('c')).toBe('/b')
    amendPile('c', 'm2', null)
    expect(pilePhoto('c')).toBe('/a')
    dropPile('c')
    expect(pilePhoto('c')).toBeUndefined()
  })

  it('leaves the room to the newest message', () => {
    pileUp('c', 'm1', 'a'.repeat(200))
    pileUp('c', 'm2', 'b'.repeat(200))
    expect(pileText('c')).toBe(`${'b'.repeat(200)}\n${'a'.repeat(80)}…`)
  })
})
