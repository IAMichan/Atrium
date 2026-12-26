import { describe, expect, it } from 'vitest'
import { placeAfterPull } from './panelPull'

const slow = 2000
const pull = (start: number, down: number, ms = slow, high = 600) =>
  placeAfterPull({ start, down, ms, low: 300, high })

describe('placeAfterPull', () => {
  it('goes to the nearest place after a slow pull', () => {
    expect(pull(300, -100)).toBe('low')
    expect(pull(300, -200)).toBe('high')
    expect(pull(600, 100)).toBe('high')
    expect(pull(600, 200)).toBe('low')
  })

  it('follows a flick', () => {
    expect(pull(300, -60, 80)).toBe('high')
    expect(pull(600, 60, 80)).toBe('low')
    expect(pull(300, 60, 80)).toBe('closed')
  })

  it('takes no flick from a finger that hardly moved', () => {
    expect(pull(300, 10, 10)).toBe('low')
    expect(pull(600, 10, 10)).toBe('high')
  })

  it('closes when pulled well below its low place', () => {
    expect(pull(300, 80)).toBe('low')
    expect(pull(300, 100)).toBe('closed')
    expect(pull(600, 400)).toBe('closed')
  })

  it('stays low when there is no room to grow', () => {
    expect(pull(300, 0, slow, 300)).toBe('low')
  })
})
