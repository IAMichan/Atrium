import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({ dir: '', locked: true }))
vi.mock('electron', () => ({
  app: { getPath: () => state.dir, getVersion: () => '1.0.0' },
  globalShortcut: {},
}))
const setActiveProxy = vi.hoisted(() => vi.fn(async (_url: string) => undefined))
vi.mock('./proxy', () => ({ setActiveProxy }))
vi.mock('./secrets', () => ({
  ENCRYPTION_UNAVAILABLE: '',
  canEncrypt: async () => true,
  encryptText: async (text: string) => `sealed ${text}`,
  decryptText: async (text: string) => (state.locked ? null : text.replace('sealed ', '')),
}))
const { DesktopSettingsStore } = await import('./desktop')

const hooks = {
  ...{ setTray: vi.fn(), toggleWindow: vi.fn(), setCoreEnv: vi.fn(), restartCore: vi.fn() },
  ...{ setAutoUpdate: vi.fn(), setBetaUpdates: vi.fn(), setHideFromCapture: vi.fn() },
}
const sealed = 'sealed http://me:secret@proxy.example:8080'
const file = (): string => join(state.dir, 'desktop-settings.json')
const kept = async (): Promise<unknown> =>
  (JSON.parse(await readFile(file(), 'utf8')) as { proxyEnc: unknown }).proxyEnc

beforeEach(async () => {
  vi.clearAllMocks()
  state.dir = await mkdtemp(join(tmpdir(), 'atrium-test-'))
  state.locked = true
  await writeFile(file(), JSON.stringify({ proxyEnc: sealed }))
})
afterEach(() => rm(state.dir, { recursive: true, force: true }))

it('keeps a proxy that the keyring could not open when another setting changes', async () => {
  const store = new DesktopSettingsStore(hooks)
  await store.load()
  await store.update({ autoUpdate: false })
  expect(await kept()).toBe(sealed)

  state.locked = false
  const next = new DesktopSettingsStore(hooks)
  await next.load()
  expect(next.proxyUrl).toBe('http://me:secret@proxy.example:8080')
  await next.update({ proxy: '' })
  expect(await kept()).toBe('')
})

it('forgets it when another proxy comes in its place', async () => {
  const store = new DesktopSettingsStore(hooks)
  await store.load()
  await store.update({ proxy: 'http://other.example:8080' })
  await store.update({ proxy: '' })
  expect(await kept()).toBe('')
})

const offline = 'socks5://127.0.0.1:1'
const coreProxy = (): unknown =>
  (hooks.setCoreEnv.mock.lastCall?.[0] as Record<string, string>).ALL_PROXY

it('stays offline while the keyring cannot open the proxy, until it can', async () => {
  const store = new DesktopSettingsStore(hooks)
  await store.load()
  expect(store.view()).toMatchObject({ proxy: '', proxyLocked: true })
  expect(setActiveProxy).toHaveBeenLastCalledWith(offline)
  expect(coreProxy()).toBe(offline)

  await store.update({ autoUpdate: false })
  expect((await store.retryProxy()).proxyLocked).toBe(true)
  expect(setActiveProxy).toHaveBeenCalledTimes(1)
  expect(hooks.restartCore).not.toHaveBeenCalled()

  state.locked = false
  expect(await store.retryProxy()).toMatchObject({ proxyLocked: false })
  expect(setActiveProxy).toHaveBeenLastCalledWith('http://me:secret@proxy.example:8080')
  expect(coreProxy()).toBe('http://me:secret@proxy.example:8080')
  expect(hooks.restartCore).toHaveBeenCalledTimes(1)
  await store.update({ autoUpdate: true })
  expect(await kept()).toBe(sealed)
})

it('connects directly only after the person removes the locked proxy', async () => {
  const store = new DesktopSettingsStore(hooks)
  await store.load()
  expect(await store.update({ proxy: '' })).toMatchObject({ proxy: '', proxyLocked: false })
  expect(setActiveProxy).toHaveBeenLastCalledWith('')
  expect(coreProxy()).toBeUndefined()
  expect(hooks.restartCore).toHaveBeenCalledTimes(1)
  expect(await kept()).toBe('')
})
