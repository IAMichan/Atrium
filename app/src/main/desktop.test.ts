import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({ dir: '', locked: true }))
vi.mock('electron', () => ({
  app: { getPath: () => state.dir, getVersion: () => '1.0.0' },
  globalShortcut: {},
}))
vi.mock('./proxy', () => ({ setActiveProxy: async () => undefined }))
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
