import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { leaveDoor, wantsSignIn } from './door'

let standalone = false
let notice: string | null = null

beforeEach(() => {
  standalone = false
  notice = null
  vi.stubGlobal('window', { matchMedia: () => ({ matches: standalone }) })
  vi.stubGlobal('navigator', {})
  vi.stubGlobal('sessionStorage', { getItem: () => notice })
})
afterEach(() => vi.unstubAllGlobals())

describe('who gets the page to sign in at once', () => {
  it('shows what Atrium is to somebody who just opens the address', () => {
    expect(wantsSignIn('')).toBe(false)
    expect(wantsSignIn('#')).toBe(false)
  })

  it('goes on for an address that was meant for the app', () => {
    for (const hash of ['#sign-in', '#paste', '#chat=1']) expect(wantsSignIn(hash)).toBe(true)
  })

  it('goes on from the icon on a home screen', () => {
    standalone = true
    expect(wantsSignIn('')).toBe(true)
  })

  it('says why somebody was signed out', () => {
    notice = 'This browser was signed out.'
    expect(wantsSignIn('')).toBe(true)
  })
})

describe('after signing in', () => {
  const replaceState = vi.fn()
  const at = (hash: string): void => {
    replaceState.mockClear()
    vi.stubGlobal('location', { hash, pathname: '/' })
    vi.stubGlobal('history', { state: null, replaceState })
    leaveDoor()
  }

  it('leaves the address of the app, and nothing else', () => {
    at('#sign-in')
    expect(replaceState).toHaveBeenCalledWith(null, '', '/')
    at('#paste')
    expect(replaceState).not.toHaveBeenCalled()
  })
})
