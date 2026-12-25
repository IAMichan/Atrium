import { EventEmitter } from 'node:events'
import type { WebContents } from 'electron'
import { describe, expect, it, vi } from 'vitest'
import { Handover } from './handover'

function page() {
  const events = new EventEmitter()
  const send = vi.fn()
  const contents = Object.assign(events, { send, isDestroyed: () => false })
  const reload = (): void => {
    events.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false })
  }
  return { contents: contents as unknown as WebContents, events, send, reload }
}

describe('Handover', () => {
  it('waits for the page, also while it loads again', () => {
    const { contents, send, reload } = page()
    const handover = new Handover<string>('channel')
    handover.give('one')
    handover.listens(contents)
    expect(send).toHaveBeenLastCalledWith('channel', 'one')
    reload()
    handover.give('two')
    expect(send).toHaveBeenCalledTimes(1)
    handover.listens(contents)
    expect(send).toHaveBeenLastCalledWith('channel', 'two')
  })

  it('does not listen once more after every reload', () => {
    const { contents, events, reload } = page()
    const handover = new Handover<string>('channel')
    for (let i = 0; i < 20; i++) {
      handover.listens(contents)
      reload()
    }
    expect(events.listenerCount('did-start-navigation')).toBe(1)
    expect(events.listenerCount('destroyed')).toBe(1)
  })
})
