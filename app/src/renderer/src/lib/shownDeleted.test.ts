import { describe, expect, it } from 'vitest'
import { NONE_SHOWN, showsDeleted, toggleShown } from './shownDeleted'

describe('shown deleted messages', () => {
  it('shows and hides one message', () => {
    const one = toggleShown(NONE_SHOWN, 'a')
    expect(showsDeleted(one, 'a')).toBe(true)
    expect(showsDeleted(one, 'b')).toBe(false)
    expect(toggleShown(one, 'a')).toEqual(NONE_SHOWN)
  })

  it('shows all of them, but not the one that was hidden again', () => {
    const all = { all: true, except: [] }
    expect(showsDeleted(all, 'loaded later')).toBe(true)
    const but = toggleShown(all, 'a')
    expect(showsDeleted(but, 'a')).toBe(false)
    expect(showsDeleted(but, 'b')).toBe(true)
  })
})
