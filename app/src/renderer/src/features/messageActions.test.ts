import { describe, expect, it, vi } from 'vitest'
import { capabilities, message } from '@/testing/fixtures'
import { allows } from './messageActions'

// The store reads the address of the window, which a test does not have.
vi.mock('@/store', () => ({ useStore: {} }))

const me = { id: 'me', name: 'You', is_me: true }
const them = { id: 't', name: 'Tom', is_me: false }

describe('what can be done to a message', () => {
  it('edits and deletes only your own', () => {
    for (const action of ['edit', 'delete'] as const) {
      const text = { text: 'hi', status: 'sent' } as const
      expect(allows(message('1', { ...text, sender: me }), action, capabilities)).toBe(true)
      expect(allows(message('1', { ...text, sender: them }), action, capabilities)).toBe(false)
    }
  })

  it('follows the network', () => {
    const m = message('1', { status: 'sent' })
    expect(allows(m, 'react', capabilities)).toBe(true)
    expect(allows(m, 'react', { ...capabilities, react: false })).toBe(false)
    expect(allows(m, 'react', undefined)).toBe(false)
  })

  it('does nothing to a message that is not sent or was deleted', () => {
    expect(allows(message('1', { status: 'failed' }), 'bookmark', capabilities)).toBe(false)
    expect(allows(message('1', { deleted: true }), 'bookmark', capabilities)).toBe(false)
  })
})
