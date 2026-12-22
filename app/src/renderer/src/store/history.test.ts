import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AtriumClient } from '@/api/client'
import { setClient } from '@/api/session'
import { chat, message } from '@/testing/fixtures'
import { createConversationActions } from './conversations'
import { emptyData } from './reducers'
import type { Get, Set } from './slice'
import type { AppState } from './types'

const key = 'chat:c1'
let state: AppState
let actions: ReturnType<typeof createConversationActions>
let client: { loadHistory: ReturnType<typeof vi.fn>; messages: ReturnType<typeof vi.fn> }

beforeEach(() => {
  state = {
    ...emptyData,
    chats: { c1: chat('c1') },
    messages: { c1: [message('m9', { timestamp: 900 })] },
    timelines: { [key]: { status: 'ready', hasMore: false, loadingMore: false } },
    historyEnd: {},
    showToast: vi.fn(),
  } as unknown as AppState
  client = {
    loadHistory: vi.fn(async () => ({ added: 1, more: true })),
    messages: vi.fn(async () => ({
      messages: [message('m1', { timestamp: 100 })],
      has_more: false,
    })),
  }
  setClient(client as unknown as AtriumClient)
  const set: Set = (partial) => {
    const next = typeof partial === 'function' ? partial(state) : partial
    state = { ...state, ...next }
  }
  const get: Get = () => state
  actions = createConversationActions(set, get)
  state = { ...state, ...actions }
})

describe('loadHistory', () => {
  it('shows what the network sent and can ask again', async () => {
    await actions.loadHistory(key)
    expect(state.messages.c1?.map((m) => m.id)).toEqual(['m1', 'm9'])
    expect(state.historyEnd).toEqual({})
  })

  it('remembers the end and does not ask the network again', async () => {
    client.loadHistory.mockResolvedValue({ added: 0, more: false })
    await actions.loadHistory(key)
    await actions.loadHistory(key)
    expect(state.historyEnd).toEqual({ c1: true })
    expect(client.loadHistory).toHaveBeenCalledTimes(1)
    // What the import brought in the meantime still has to show.
    expect(client.messages).toHaveBeenCalled()
  })

  it('lets the chat offer another try when it did not work', async () => {
    client.loadHistory.mockRejectedValue(new Error('This account is not connected right now'))
    await expect(actions.loadHistory(key)).rejects.toThrow('not connected')
    expect(state.historyEnd).toEqual({})
  })
})

describe('closeConversation', () => {
  it('closes the chat, keeps the cursor on it and lets Back open it again', () => {
    state = { ...state, activeKey: key, soloKey: null, back: ['chat:c0'], ahead: ['chat:c2'] }
    expect(actions.closeConversation()).toBe(true)
    expect(state).toMatchObject({
      activeKey: null,
      cursorKey: key,
      back: ['chat:c0', key],
      ahead: [],
    })
    expect(actions.closeConversation()).toBe(false)
  })

  it('leaves the chat of a window for one chat open', () => {
    state = { ...state, activeKey: key, soloKey: key }
    expect(actions.closeConversation()).toBe(false)
    expect(state.activeKey).toBe(key)
  })
})
