import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AtriumClient } from '@/api/client'
import { setClient } from '@/api/session'
import type { Get, Set } from './slice'
import { createStatusActions } from './status'
import type { AppState } from './types'

let state: AppState
let known: Record<string, number>
const seeStatuses = vi.fn(async () => undefined)
const statusSeen = vi.fn(async () => known)

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: vi.fn() })
  known = {}
  setClient({ seeStatuses, statusSeen } as unknown as AtriumClient)
  const set = ((patch: Partial<AppState> | ((s: AppState) => Partial<AppState>)) => {
    state = { ...state, ...(typeof patch === 'function' ? patch(state) : patch) }
  }) as Set
  const get: Get = () => state
  state = { statusSeen: {}, chats: {}, messages: {}, ...createStatusActions(set, get) } as AppState
})

describe('what you looked at', () => {
  it('is told to the core once', () => {
    state.seeStatuses({ noor: 5 })
    state.seeStatuses({ noor: 4 })
    expect(state.statusSeen).toEqual({ noor: 5 })
    expect(seeStatuses.mock.calls).toEqual([[{ noor: 5 }]])
  })

  it('comes together from the phone and from here', async () => {
    state.statusSeen = { noor: 5, kai: 5 }
    known = { noor: 9, alex: 3 }
    await state.readStatuses()
    expect(state.statusSeen).toEqual({ noor: 9, kai: 5, alex: 3 })
    expect(seeStatuses.mock.calls).toEqual([[{ kai: 5 }]])
  })

  it('stays here with a core that does not keep it', async () => {
    state.statusSeen = { noor: 5 }
    statusSeen.mockRejectedValueOnce(new Error('404'))
    await state.readStatuses()
    expect(state.statusSeen).toEqual({ noor: 5 })
  })
})
