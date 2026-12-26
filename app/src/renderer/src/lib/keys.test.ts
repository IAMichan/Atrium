import { expect, it } from 'vitest'
import { isComposing } from './keys'

it('knows a key that belongs to an input method', () => {
  expect(isComposing({ isComposing: true, keyCode: 229 })).toBe(true)
  // Safari: the Enter that ends the composition comes after it.
  expect(isComposing({ isComposing: false, keyCode: 229 })).toBe(true)
  expect(isComposing({ isComposing: false, keyCode: 13 })).toBe(false)
})
