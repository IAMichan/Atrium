import { describe, expect, it } from 'vitest'
import { arrowTo } from './arrowKeys'

describe('arrowTo', () => {
  it('goes along the tabs and round at the ends', () => {
    expect(arrowTo('tab', 'ArrowRight', 0, 3)).toBe(1)
    expect(arrowTo('tab', 'ArrowRight', 2, 3)).toBe(0)
    expect(arrowTo('tab', 'ArrowLeft', 0, 3)).toBe(2)
    expect(arrowTo('tab', 'Home', 2, 3)).toBe(0)
    expect(arrowTo('tab', 'End', 0, 3)).toBe(2)
  })

  it('also takes up and down for choices, and leaves them alone for tabs', () => {
    expect(arrowTo('radio', 'ArrowDown', 0, 3)).toBe(1)
    expect(arrowTo('radio', 'ArrowUp', 0, 3)).toBe(2)
    expect(arrowTo('tab', 'ArrowDown', 0, 3)).toBeNull()
  })

  it('leaves other keys alone', () => {
    expect(arrowTo('tab', 'Enter', 0, 3)).toBeNull()
    expect(arrowTo('radio', 'Tab', 0, 3)).toBeNull()
  })
})
