import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AppState } from '@/store/types'

vi.stubGlobal('location', { search: '' })
const { hotkeyActions, matches, writeNext } = await import('./commands')

describe('finding a name', () => {
  it('needs a word that starts with each word of the query', () => {
    expect(matches('van zo', 'Zoë van der Berg')).toBe(true)
    expect(matches('zoe', 'Zoë van der Berg')).toBe(true)
    expect(matches('BERG', 'zoe.berg@example.com')).toBe(true)
    // In the middle of a word, and half of the query.
    expect(matches('erg', 'Zoë van der Berg')).toBe(false)
    expect(matches('zoe piet', 'Zoë van der Berg')).toBe(false)
  })
  it('goes along with a query that changes', () => {
    expect(matches('zoe', 'Zoë')).toBe(true)
    expect(matches('piet', 'Zoë')).toBe(false)
    expect(matches('', 'Zoë')).toBe(true)
    expect(matches('zoe', 'Zoë')).toBe(true)
  })
})

describe('the shortcut to merge', () => {
  const press = (keys: Pick<AppState, 'cursorKey' | 'activeKey'>) => {
    const openDialog = vi.fn()
    hotkeyActions.merge({ ...keys, openDialog } as unknown as AppState)
    return openDialog
  }

  it('is about the marked chat, not the open one', () => {
    expect(press({ cursorKey: 'c:p2', activeKey: 'c:p1' })).toHaveBeenCalledWith({
      type: 'merge',
      key: 'c:p2',
    })
  })
  it('does nothing in a group', () => {
    expect(press({ cursorKey: null, activeKey: 'chat:g1' })).not.toHaveBeenCalled()
  })
})

describe('the shortcut to reply', () => {
  afterEach(() => vi.unstubAllGlobals())

  const press = (answering: string | null) => {
    const row = { dataset: { message: 'm1' }, dispatchEvent: vi.fn() }
    const field = { focus: vi.fn() }
    vi.stubGlobal('document', {
      activeElement: { closest: () => row },
      querySelector: (selector: string) => (selector === '[data-composer]' ? field : null),
    })
    hotkeyActions.msgReply({ replyTo: answering ? { id: answering } : null } as AppState)
    return { asked: row.dispatchEvent.mock.calls[0]?.[0]?.detail, focused: field.focus }
  }

  it('answers the message you walked to', () => {
    expect(press(null).asked).toEqual({ action: 'reply' })
    expect(press('m2').asked).toEqual({ action: 'reply' })
  })
  it('goes back to the field when that message is answered already', () => {
    const { asked, focused } = press('m1')
    expect(asked).toBeUndefined()
    expect(focused).toHaveBeenCalled()
  })
})

describe('picking a chat', () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  const pick = (touch: boolean) => {
    vi.useFakeTimers()
    const field = { focus: vi.fn() }
    vi.stubGlobal('window', { matchMedia: () => ({ matches: touch }) })
    vi.stubGlobal('document', { querySelector: () => field })
    writeNext()
    vi.runAllTimers()
    return field.focus
  }

  it('puts the cursor in the message field', () => {
    expect(pick(false)).toHaveBeenCalled()
  })
  it('keeps the on-screen keyboard away', () => {
    expect(pick(true)).not.toHaveBeenCalled()
  })
})
