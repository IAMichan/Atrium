import { afterEach, describe, expect, it, vi } from 'vitest'
import { useLock } from './appLock'
import { notify } from './notify'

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
