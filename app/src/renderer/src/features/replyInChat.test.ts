import { beforeEach, describe, expect, it, vi } from 'vitest'
import { message } from '@/testing/fixtures'
import { replyInChat } from './messageActions'

const { state } = vi.hoisted(() => ({
  state: {
    view: 'inbox',
    activeKey: null as string | null,
    replyTo: null as unknown,
    panelOpen: true,
    side: { type: 'files' } as unknown,
    openChat: vi.fn(() => {
      state.replyTo = null
    }),
    setReplyTo: (m: unknown) => {
      state.replyTo = m
    },
  },
}))
vi.mock('@/store', () => ({
  useStore: { getState: () => state, setState: (s: object) => Object.assign(state, s) },
}))
vi.mock('@/store/selectors', () => ({
  conversationByKey: (_: unknown, key: string) => ({ chatIds: [key] }),
}))

let narrow = false
vi.stubGlobal('window', { matchMedia: () => ({ matches: narrow }) })

describe('answering from the viewer', () => {
  const m = message('1', { status: 'sent' })
  beforeEach(() => {
    narrow = false
    Object.assign(state, { view: 'inbox', replyTo: null, panelOpen: true, side: { type: 'files' } })
    state.openChat.mockClear()
  })

  it('stays in the chat that is open', () => {
    state.activeKey = m.chat_id
    replyInChat(m)
    expect(state.openChat).not.toHaveBeenCalled()
    expect(state.replyTo).toBe(m)
    expect(state.side).toEqual({ type: 'files' })
  })

  it('opens the chat first from another chat or page', () => {
    state.activeKey = 'other'
    replyInChat(m)
    expect(state.openChat).toHaveBeenCalledWith(m.chat_id)
    expect(state.replyTo).toBe(m)
    Object.assign(state, { activeKey: m.chat_id, view: 'files' })
    replyInChat(m)
    expect(state.openChat).toHaveBeenCalledTimes(2)
  })

  it('takes away a panel that hides the message field', () => {
    narrow = true
    state.activeKey = m.chat_id
    replyInChat(m)
    expect(state).toMatchObject({ panelOpen: false, side: null, replyTo: m })
  })
})
