import { describe, expect, it } from 'vitest'
import { codeIn, factsIn, isIban } from './facts'

const NOW = new Date(2026, 5, 10, 9).getTime() // a Wednesday
const seen = (text: string) =>
  factsIn(text, NOW, NOW).map((f) => [f.type, text.slice(f.start, f.end)])

describe('factsIn', () => {
  it('finds what you can use', () => {
    expect(seen('Bel 06-5550 0142 of mail sanne@example.com')).toEqual([
      ['phone', '06-5550 0142'],
      ['email', 'sanne@example.com'],
    ])
    expect(seen('+31 6 5550 0142')).toEqual([['phone', '+31 6 5550 0142']])
    expect(seen('Naar NL91 ABNA 0417 1643 00 OK')).toEqual([['iban', 'NL91 ABNA 0417 1643 00']])
  })
  it('reads a moment from when it was said', () => {
    const [when] = factsIn('Zullen we morgen om 15:00 bellen?', NOW, NOW)
    expect(when).toMatchObject({ type: 'when', at: new Date(2026, 5, 11, 15).getTime() })
    expect(seen('See you Friday at 7 pm!')).toEqual([['when', 'Friday at 7 pm']])
    expect(factsIn('morgen om 15:00', NOW, NOW + 3 * 86_400_000)).toEqual([])
  })
  it('leaves other numbers alone', () => {
    for (const text of [
      'Order 20261224001',
      '€ 1.234,56',
      '2026-12-24',
      '192.168.178.100',
      'v0123456789x',
    ])
      expect(seen(text)).toEqual([])
    expect(isIban('NL92ABNA0417164300')).toBe(false)
  })
})

describe('codeIn', () => {
  it('finds the one code of a sign-in message', () => {
    expect(codeIn('Your WhatsApp code: 123-456. Do not share it')).toBe('123456')
    expect(codeIn('G-481516 is your Google verification code.')).toBe('481516')
    expect(codeIn('Je inlogcode is 8842')).toBe('8842')
  })
  it('says nothing when it is not sure', () => {
    expect(codeIn('See you in 2026')).toBeNull()
    expect(codeIn('Use code 1234 or 5678')).toBeNull()
    expect(codeIn('The code is at https://example.com/123456')).toBeNull()
  })
})
