import { afterEach, describe, expect, it, vi } from 'vitest'
import { useLock } from './appLock'
import { clearRead, notify } from './notify'

const shown = vi.fn()
vi.stubGlobal('window', { atrium: { notify: shown } })

afterEach(() => {
  shown.mockClear()
  useLock.setState({ locked: false })
})

describe('notify', () => {
  const payload = { title: 'Jonas', body: 'The key is under the mat', chatId: 'c1' }

  it('shows the message as it is', () => {
    notify(payload)
    expect(shown).toHaveBeenCalledWith(expect.objectContaining(payload))
  })

  it('names nobody while Atrium is locked', () => {
    useLock.setState({ locked: true })
    notify(payload)
    expect(shown).toHaveBeenCalledTimes(1)
    expect(JSON.stringify(shown.mock.calls)).not.toMatch(/Jonas|mat/)
  })
})

describe('clearRead', () => {
  it('only takes away what is about a chat that was read', async () => {
    const note = (data: unknown) => ({ data, close: vi.fn() })
    const read = note({ chat: 'read' })
    const others = [
      note({ chat: 'new' }),
      note({ chat: 'read', loose: true }), // it rings
      note({ chat: '', mail: 'mail:1' }),
      note(null),
    ]
    const registration = { getNotifications: () => Promise.resolve([read, ...others]) }
    vi.stubGlobal('navigator', {
      serviceWorker: { getRegistration: () => Promise.resolve(registration) },
    })
    await clearRead((chat) => chat === 'read')
    expect(read.close).toHaveBeenCalledTimes(1)
    for (const other of others) expect(other.close).not.toHaveBeenCalled()
  })
})
