import { afterEach, describe, expect, it, vi } from 'vitest'
import { allowHaptics, haptic, hapticError, hapticOnRelease, hapticsBy } from './haptics'

const device = (navigator: object, coarse: boolean): void => {
  vi.stubGlobal('navigator', navigator)
  vi.stubGlobal('matchMedia', () => ({ matches: coarse }))
}

afterEach(() => {
  allowHaptics(true)
  vi.unstubAllGlobals()
})

describe('haptics', () => {
  it('ticks once on Android, and not again when the finger lets go', () => {
    const vibrate = vi.fn()
    device({ vibrate, userAgent: 'Android' }, true)
    haptic()
    hapticOnRelease()
    expect(vibrate).toHaveBeenCalledTimes(1)
  })
  it('feels different when something did not work', () => {
    const vibrate = vi.fn()
    device({ vibrate, userAgent: 'Android' }, true)
    haptic()
    hapticError()
    expect(vibrate.mock.calls[1]).not.toEqual(vibrate.mock.calls[0])
  })
  it('stays still when the setting is off', () => {
    const vibrate = vi.fn()
    device({ vibrate, userAgent: 'Android' }, true)
    allowHaptics(false)
    haptic()
    expect(vibrate).not.toHaveBeenCalled()
  })
  it('knows which devices can tick', () => {
    device({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X)' }, true)
    expect(hapticsBy()).toBe('switch')
    device({ userAgent: 'Mozilla/5.0 (Macintosh)' }, true)
    expect(hapticsBy()).toBe(null)
    device({ userAgent: 'Windows', vibrate: vi.fn() }, false)
    expect(hapticsBy()).toBe(null)
  })
})
