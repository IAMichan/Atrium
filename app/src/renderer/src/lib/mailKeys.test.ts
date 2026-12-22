import { describe, expect, it } from 'vitest'
import { mailKeyOf, showMailKey } from './mailKeys'

describe('mailKeyOf', () => {
  it.each([
    ['j', 'next'],
    ['arrowup', 'previous'],
    ['o', 'open'],
    ['e', 'archive'],
    ['#', 'trash'],
    ['delete', 'trash'],
    ['a', 'replyAll'],
    ['u', 'unread'],
    ['mod+n', 'compose'],
    ['/', 'search'],
    ['q', null],
    ['i', null],
  ])('%s is %s', (combo, action) => expect(mailKeyOf(combo, {})).toBe(action))

  it('goes to the inbox with g and then i', () => {
    expect(mailKeyOf('i', {}, { combo: 'g', ago: 200 })).toBe('inbox')
    expect(mailKeyOf('i', {}, { combo: 'g', ago: 5000 })).toBeNull()
  })
  it('does nothing else right after g', () =>
    expect(mailKeyOf('e', {}, { combo: 'g', ago: 200 })).toBeNull())
  it('follows the keys that someone chose for chats', () => {
    expect(mailKeyOf('n', { next: 'n' })).toBe('next')
    expect(mailKeyOf('j', { next: 'n' })).toBeNull()
    expect(showMailKey('next', { next: 'n' })).toBe('N')
  })
})
