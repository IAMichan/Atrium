import { describe, expect, it } from 'vitest'
import { isLong } from './fold'

describe('isLong', () => {
  it('leaves ordinary messages alone', () => {
    expect(isLong('')).toBe(false)
    expect(isLong('a'.repeat(1200))).toBe(false)
    expect(isLong(Array(18).fill('line').join('\n'))).toBe(false)
  })

  it('folds much text and many short lines', () => {
    expect(isLong('a'.repeat(1201))).toBe(true)
    expect(isLong(Array(19).fill('line').join('\n'))).toBe(true)
  })
})
