import { describe, expect, it } from 'vitest'
import { t3Link } from './t3link'

const thread = { environment: '7b32-ab', id: 'mcp:launch:3cb0' }

describe('t3Link', () => {
  it('opens a thread or a new one with the text', () => {
    expect(t3Link('Hi & bye', thread)).toBe(
      't3code://threads/7b32-ab/mcp:launch:3cb0?prompt=Hi%20%26%20bye',
    )
    expect(t3Link('Hi', null)).toBe('t3code://new?prompt=Hi')
    expect(t3Link('', thread)).toBe('t3code://threads/7b32-ab/mcp:launch:3cb0')
  })
  it('keeps everything in the text out of the command line', () => {
    const link = t3Link('" --inspect\n%PATH% & del \u00e9 \ud83d', null)
    expect(link).toMatch(/^t3code:\/\/new\?prompt=[A-Za-z0-9%\-_.!~*'()]+$/)
  })
  it('refuses what cannot be a link', () => {
    for (const bad of ['', '  ', 'x'.repeat(8001), 5, null]) expect(t3Link(bad, null)).toBeNull()
    for (const bad of [undefined, {}, { ...thread, id: 'a/b' }, { ...thread, environment: 'a?b' }])
      expect(t3Link('Hi', bad)).toBeNull()
    expect(t3Link('😀'.repeat(3000), null)).toBeNull() // too long once encoded
  })
})
