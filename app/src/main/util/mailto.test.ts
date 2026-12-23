import { describe, expect, it } from 'vitest'
import { isMailto, mailtoFrom } from './mailto'

describe('mailto', () => {
  it('finds the address between other arguments', () => {
    const link = 'mailto:a@example.com?subject=Hi%20there'
    expect(mailtoFrom(['atrium', '--hidden', link])).toBe(link)
    expect(mailtoFrom(['atrium', 'MAILTO:a@example.com'])).toBe('MAILTO:a@example.com')
    expect(mailtoFrom(['atrium', '--hidden'])).toBeNull()
    expect(mailtoFrom(['mailto:program'])).toBeNull()
  })
  it('takes nothing else', () => {
    for (const value of [
      'https://example.com',
      ' mailto:a@example.com',
      'mailto:a\nb',
      `mailto:${'a'.repeat(20_000)}`,
      5,
      null,
    ]) {
      expect(isMailto(value)).toBe(false)
    }
  })
})
