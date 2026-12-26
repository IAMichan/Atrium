import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AtriumClient } from '@/api/client'
import { setClient } from '@/api/session'
import type { LoginStep } from '@/api/types'
import { createLoginActions } from './login'
import type { Get, Set } from './slice'
import type { AppState } from './types'

const qr = (data = 'one'): LoginStep => ({
  login_id: 'l1',
  step_id: 's1',
  type: 'display_and_wait',
  instructions: 'Scan it',
  display: { type: 'qr', data },
})

let state: AppState
let actions: ReturnType<typeof createLoginActions>
const waitLogin = vi.fn<AtriumClient['waitLogin']>()

beforeEach(() => {
  vi.useFakeTimers()
  waitLogin.mockReset()
  state = {
    login: { step: qr(), network: 'whatsapp', busy: false, error: null },
  } as unknown as AppState
  setClient({ waitLogin } as unknown as AtriumClient)
  const set: Set = (partial) => {
    state = { ...state, ...(typeof partial === 'function' ? partial(state) : partial) }
  }
  const get: Get = () => state
  actions = createLoginActions(set, get)
})
afterEach(() => vi.useRealTimers())

describe('followLogin', () => {
  it('ends the step when nothing answers any more, so there is a way to start again', async () => {
    waitLogin.mockRejectedValue(new Error('Cannot reach the core'))
    const following = actions.followLogin(new AbortController().signal)
    await vi.runAllTimersAsync()
    await following
    expect(waitLogin).toHaveBeenCalledTimes(5)
    expect(state.login.step?.error).toBe('Cannot reach the core')
  })

  it('takes an error away once the same code is followed again', async () => {
    const controller = new AbortController()
    waitLogin.mockRejectedValueOnce(new Error('Cannot reach the core'))
    waitLogin.mockResolvedValueOnce(qr())
    waitLogin.mockImplementationOnce(() => {
      controller.abort()
      return Promise.reject(new Error('stopped'))
    })
    const following = actions.followLogin(controller.signal)
    await vi.advanceTimersByTimeAsync(0)
    expect(state.login.error).toBe('Cannot reach the core')
    await vi.runAllTimersAsync()
    await following
    expect(state.login.error).toBeNull()
    expect(state.login.step?.error).toBeUndefined()
  })
})
