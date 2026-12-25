import { describe, expect, it } from 'vitest'
import { moved, phoneTabs, type PhoneTab } from './phoneTabs'

const without = (...ids: PhoneTab[]): ReadonlySet<PhoneTab> => new Set(ids)

describe('phoneTabs', () => {
  it('fills the bar with what there is something in', () => {
    expect(phoneTabs([], without())).toEqual(['chats', 'mail', 'communities', 'status'])
    expect(phoneTabs([], without('mail', 'status'))).toEqual([
      'chats',
      'communities',
      'today',
      'calls',
    ])
  })

  it('keeps your own choice in its order, also when a page is empty', () => {
    expect(phoneTabs(['calls', 'chats', 'mail'], without('mail'))).toEqual([
      'calls',
      'chats',
      'mail',
    ])
  })

  it('always has the chats, no doubles, nothing unknown and at most four', () => {
    expect(phoneTabs(['mail', 'nope', 'mail', 'calls', 'files', 'today'], without())).toEqual([
      'chats',
      'mail',
      'calls',
      'files',
    ])
  })
})

describe('moved', () => {
  it('moves one place and stops at the ends', () => {
    expect(moved(['a', 'b', 'c'], 'c', -1)).toEqual(['a', 'c', 'b'])
    expect(moved(['a', 'b', 'c'], 'a', 1)).toEqual(['b', 'a', 'c'])
    expect(moved(['a', 'b'], 'a', -1)).toEqual(['a', 'b'])
  })
})
