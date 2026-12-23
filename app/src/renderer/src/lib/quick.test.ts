import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  CHAT_ACTIONS,
  SWIPE_AT,
  cleanReactions,
  completeSmiley,
  createSwipe,
  known,
  toggled,
} from './quick'

describe('lists from the settings', () => {
  it('keeps what is known, once, in the chosen order', () => {
    expect(known(['pin', 'gone', 'read', 'pin', 3], CHAT_ACTIONS)).toEqual(['pin', 'read'])
  })

  it('switches a value on in the fixed order, and off again', () => {
    expect(toggled(['pin'], 'read', CHAT_ACTIONS)).toEqual(['read', 'pin'])
    expect(toggled(['read', 'pin'], 'read', CHAT_ACTIONS)).toEqual(['pin'])
  })

  it('keeps only single emoji as reactions, at most eight', () => {
    expect(cleanReactions(['👍', 'ok', '👍', '👍👍', 5, '👨‍👩‍👧', '🇳🇱', ''])).toEqual([
      '👍',
      '👨‍👩‍👧',
      '🇳🇱',
    ])
    expect(cleanReactions([...'😀😁😂😃😄😅😆😇😈😉'])).toHaveLength(8)
  })
})

describe('completeSmiley', () => {
  const type = (text: string): string | undefined => completeSmiley(text, text.length)?.text

  it('replaces a smiley when a space follows', () => {
    expect(type('hi :) ')).toBe('hi 🙂 ')
    expect(type(':D ')).toBe('😄 ')
  })

  it('leaves links, times and half words alone', () => {
    for (const text of ['http:// ', 'a:) ', '10:0 ', ':)', 'constructor ']) {
      expect(type(text)).toBeUndefined()
    }
  })

  it('keeps the text after the caret and puts the caret behind the space', () => {
    expect(completeSmiley('a :) b', 5)).toEqual({ text: 'a 🙂 b', caret: 5 })
  })
})

describe('createSwipe', () => {
  beforeEach(() => void vi.useFakeTimers())
  afterEach(() => void vi.useRealTimers())
  const make = () => {
    const move = vi.fn()
    const done = vi.fn()
    return { move, done, swipe: createSwipe(move, done) }
  }

  it('does its work once, after the gesture', () => {
    const { move, done, swipe } = make()
    for (let i = 0; i < 20; i++) swipe.wheel(SWIPE_AT / 4, 0)
    expect(done).not.toHaveBeenCalled()
    vi.runAllTimers()
    expect(done.mock.calls).toEqual([['left']])
    expect(move).toHaveBeenLastCalledWith(0)
  })

  it('does nothing when it was too short or when you went back', () => {
    const { done, swipe } = make()
    swipe.wheel(SWIPE_AT / 2, 0)
    vi.runAllTimers()
    swipe.wheel(SWIPE_AT, 0)
    swipe.wheel(-SWIPE_AT, 0)
    vi.runAllTimers()
    expect(done).not.toHaveBeenCalled()
  })

  it('never turns scrolling into a swipe', () => {
    const { move, done, swipe } = make()
    expect(swipe.wheel(1, 20)).toBe(false)
    expect(swipe.wheel(200, 0)).toBe(false)
    vi.runAllTimers()
    expect(move).not.toHaveBeenCalled()
    expect(done).not.toHaveBeenCalled()
  })
})
