import { describe, expect, it } from 'vitest'
import { hasAction, hasCondition, thenLines, whenLines, wordsOf } from './mailRules'

describe('rules in words', () => {
  it('splits words', () =>
    expect(wordsOf(' shop, web store;shop\n')).toEqual(['shop', 'web store']))

  it('names every condition and action', () => {
    expect(
      whenLines({ from: ['a'], subject: ['x', 'y', 'z'], has_files: false, list: true }),
    ).toEqual([
      'The sender has “a”',
      'The subject has “x”, “y” or “z”',
      'It has no files',
      'It is a newsletter',
    ])
    const folders = [{ id: 'f', mailbox_id: 'b', name: 'Shops', unread: 0, total: 0 }]
    const then = { folder_id: 'f', read: true, star: true, notify: 'never' as const }
    expect(thenLines({ then, stop: true }, folders)).toEqual([
      'Move to Shops',
      'Mark as read',
      'Add a star',
      'No notification',
      'Leave out the rules after it',
    ])
  })

  it('knows when a rule is not finished', () => {
    expect(hasCondition({ from: [] })).toBe(false)
    expect(hasCondition({ list: false })).toBe(true)
    expect(hasAction({ then: { move: '' } })).toBe(false)
    expect(hasAction({ then: {}, stop: true })).toBe(true)
  })
})
