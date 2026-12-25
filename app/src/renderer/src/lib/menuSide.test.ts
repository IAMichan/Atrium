import { describe, expect, it } from 'vitest'
import { menuSide } from './menuSide'

describe('menuSide', () => {
  it('keeps the side that was asked for when the menu fits there', () => {
    expect(menuSide('bottom', 200, { top: 100, bottom: 130 }, 800)).toEqual({ side: 'bottom' })
    expect(menuSide('top', 200, { top: 700, bottom: 730 }, 800)).toEqual({ side: 'top' })
  })

  it('goes to the other side when only that has room', () => {
    expect(menuSide('bottom', 200, { top: 700, bottom: 730 }, 800)).toEqual({ side: 'top' })
    expect(menuSide('top', 200, { top: 100, bottom: 130 }, 800)).toEqual({ side: 'bottom' })
  })

  it('scrolls on the larger side when it fits on neither, as on a phone on its side', () => {
    expect(menuSide('top', 420, { top: 300, bottom: 340 }, 390)).toEqual({
      side: 'top',
      maxHeight: 286,
    })
    expect(menuSide('top', 420, { top: 60, bottom: 100 }, 390)).toEqual({
      side: 'bottom',
      maxHeight: 276,
    })
  })

  it('stays clear of the clock and the home bar of a phone', () => {
    const safe = { top: 59, bottom: 21 }
    expect(menuSide('top', 200, { top: 250, bottom: 280 }, 800, safe)).toEqual({ side: 'bottom' })
    expect(menuSide('bottom', 420, { top: 60, bottom: 100 }, 390, safe)).toEqual({
      side: 'bottom',
      maxHeight: 255,
    })
  })
})
