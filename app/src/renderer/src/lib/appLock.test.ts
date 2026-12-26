import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const device = vi.hoisted(() => ({ knows: true }))
vi.mock('./biometrics', () => ({
  enrollBiometrics: () => Promise.resolve(device.knows ? 'key-1' : null),
  verifyBiometrics: (id: string) => Promise.resolve(device.knows && id === 'key-1'),
}))

const store = (): Storage => {
  const items = new Map<string, string>()
  return {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    removeItem: (key: string) => void items.delete(key),
  } as Storage
}

let page: EventTarget
let local: Storage
let session: Storage

/** Atrium as it is after loading the page, with what an earlier page stored. */
async function load(busy?: () => boolean) {
  vi.resetModules()
  // This puts the clock back too.
  const now = Date.now()
  vi.clearAllTimers()
  vi.setSystemTime(now)
  page = new EventTarget()
  vi.stubGlobal('window', page)
  const lock = await import('./appLock')
  lock.startAppLock(busy)
  return lock
}

/** The real hash with a thousandth of the rounds, which take most of a second on a busy computer. */
const derive = crypto.subtle.deriveBits.bind(crypto.subtle)
let asked: number[]

beforeEach(() => {
  asked = []
  vi.spyOn(crypto.subtle, 'deriveBits').mockImplementation((how, key, length) => {
    const params = how as Pbkdf2Params
    asked.push(params.iterations)
    return derive({ ...params, iterations: params.iterations / 1000 }, key, length)
  })
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] })
  vi.setSystemTime(new Date('2026-06-01T09:00:00Z'))
  local = store()
  session = store()
  vi.stubGlobal('localStorage', local)
  vi.stubGlobal('sessionStorage', session)
  vi.stubGlobal('BroadcastChannel', undefined)
  vi.stubGlobal('document', Object.assign(new EventTarget(), { hasFocus: () => true }))
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const CODE = 'ABCD-EFGH-JKLM-NPQR'

describe('the passcode', () => {
  it('locks nothing without one', async () => {
    const lock = await load()
    expect(lock.useLock.getState()).toMatchObject({ on: false, locked: false })
    expect(lock.lockNow()).toBe(false)
    expect(lock.isLocked()).toBe(false)
  })

  it('stores neither the passcode nor the recovery code', async () => {
    const lock = await load()
    await lock.setPasscode('blue heron', CODE)
    const raw = local.getItem('atrium.lock') ?? ''
    expect(lock.parseKept(raw)).toMatchObject({ rounds: 600_000, tries: 0 })
    expect(asked).toEqual([600_000, 600_000])
    expect(raw).not.toContain('heron')
    expect(raw).not.toContain('ABCD')
  })

  it('opens with the right passcode only', async () => {
    const lock = await load()
    await lock.setPasscode('blue heron', CODE)
    expect(lock.isLocked()).toBe(false)
    lock.lockNow()
    expect(lock.isLocked()).toBe(true)
    expect(lock.inUse()).toBe(false)
    expect(await lock.unlock('blue herring')).toBe(null)
    expect(lock.isLocked()).toBe(true)
    expect(await lock.unlock('blue heron')).toBe('pass')
    expect(lock.inUse()).toBe(true)
  })

  it('opens with the recovery code, and then forgets the passcode', async () => {
    const lock = await load()
    await lock.setPasscode('blue heron', CODE)
    lock.lockNow()
    expect(await lock.unlock('abcd efgh jklm npqr')).toBe('code')
    expect(lock.useLock.getState()).toMatchObject({ on: false, locked: false })
    expect(local.getItem('atrium.lock')).toBe(null)
  })

  it('makes you wait after five wrong tries, also after loading the page again', async () => {
    let lock = await load()
    await lock.setPasscode('blue heron', CODE)
    lock.lockNow()
    for (let i = 0; i < 5; i += 1) expect(await lock.unlock('no')).toBe(null)
    lock = await load()
    await expect(lock.unlock('blue heron')).rejects.toBeInstanceOf(lock.WaitError)
    expect(lock.isLocked()).toBe(true)
    vi.setSystemTime(Date.now() + 31_000)
    expect(await lock.unlock('blue heron')).toBe('pass')
    expect(lock.parseKept(local.getItem('atrium.lock'))).toMatchObject({ tries: 0, until: 0 })
  })

  it('needs the old passcode to change it or to turn it off', async () => {
    const lock = await load()
    await lock.setPasscode('blue heron', CODE)
    expect(await lock.changePasscode('wrong', 'grey heron')).toBe(false)
    expect(await lock.changePasscode('blue heron', 'grey heron')).toBe(true)
    expect(await lock.removePasscode('blue heron')).toBe(false)
    expect(lock.useLock.getState().on).toBe(true)
    expect(await lock.removePasscode('grey heron')).toBe(true)
    expect(lock.useLock.getState().on).toBe(false)
  })
})

describe('a face or finger', () => {
  it('opens only when you turned it on and the device knows you', async () => {
    const lock = await load()
    device.knows = true
    await lock.setPasscode('471147', CODE, 6)
    expect(lock.useLock.getState()).toMatchObject({ digits: 6, bio: false })
    lock.lockNow()
    expect(await lock.unlockWithBiometrics()).toBe(false)
    expect(await lock.unlock('471147')).toBe('pass')

    device.knows = false
    expect(await lock.setBiometrics(true)).toBe(false)
    expect(lock.useLock.getState().bio).toBe(false)
    device.knows = true
    expect(await lock.setBiometrics(true)).toBe(true)
    lock.lockNow()
    device.knows = false
    expect(await lock.unlockWithBiometrics()).toBe(false)
    expect(lock.isLocked()).toBe(true)
    device.knows = true
    expect(await lock.unlockWithBiometrics()).toBe(true)
    expect(lock.isLocked()).toBe(false)
  })
})

describe('when it locks', () => {
  it('locks after the time you chose without using it', async () => {
    const lock = await load()
    await lock.setPasscode('blue heron', CODE)
    lock.setLockAfter(5)
    vi.advanceTimersByTime(4 * 60_000)
    page.dispatchEvent(new Event('keydown'))
    vi.advanceTimersByTime(4 * 60_000)
    expect(lock.isLocked()).toBe(false)
    vi.advanceTimersByTime(61_000)
    expect(lock.isLocked()).toBe(true)
  })

  it('waits for the end of a call, and never locks by itself at 0', async () => {
    let calling = true
    const lock = await load(() => calling)
    await lock.setPasscode('blue heron', CODE)
    lock.setLockAfter(1)
    vi.advanceTimersByTime(10 * 60_000)
    expect(lock.isLocked()).toBe(false)
    calling = false
    lock.setLockAfter(0)
    vi.advanceTimersByTime(10 * 60 * 60_000)
    expect(lock.isLocked()).toBe(false)
  })

  it('locks at the first touch after the computer slept', async () => {
    const lock = await load()
    await lock.setPasscode('blue heron', CODE)
    vi.setSystemTime(Date.now() + 60 * 60_000)
    page.dispatchEvent(new Event('pointermove'))
    expect(lock.isLocked()).toBe(true)
  })

  it('asks at the start, but not after a reload', async () => {
    let lock = await load()
    await lock.setPasscode('blue heron', CODE)
    page.dispatchEvent(new Event('pagehide'))
    vi.setSystemTime(Date.now() + 2000)
    lock = await load()
    expect(lock.isLocked()).toBe(false)
    page.dispatchEvent(new Event('pagehide'))
    vi.setSystemTime(Date.now() + 60_000)
    lock = await load()
    expect(lock.isLocked()).toBe(true)
    page.dispatchEvent(new Event('pagehide'))
    lock = await load()
    expect(lock.isLocked()).toBe(true)
  })
})

describe('the parts', () => {
  it('waits longer every time, and at most fifteen minutes', async () => {
    const { waitAfter } = await load()
    expect([4, 5, 6, 7, 40].map(waitAfter)).toEqual([0, 30_000, 60_000, 120_000, 900_000])
  })

  it('makes recovery codes that it can read back', async () => {
    const { newRecoveryCode, readRecoveryCode } = await load()
    const code = newRecoveryCode()
    expect(code).toMatch(/^([A-HJ-NP-Z2-9]{4}-){3}[A-HJ-NP-Z2-9]{4}$/)
    expect(readRecoveryCode(` ${code.toLowerCase()} `)).toBe(code.replaceAll('-', ''))
    expect(readRecoveryCode('ABCD')).toBe(null)
    expect(readRecoveryCode('ABCD-EFGH-JKLM-NPQ0')).toBe(null)
  })

  it('does not trust what is stored', async () => {
    const { parseKept } = await load()
    for (const bad of [null, '', '{', '{}', '{"v":1}', '{"v":2}']) expect(parseKept(bad)).toBe(null)
  })
})
