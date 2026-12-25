import { beforeEach, expect, it, vi } from 'vitest'

const kept = new Map<string, Response>()
const cache = {
  keys: () => Promise.resolve([...kept.keys()]),
  match: (key: string) => Promise.resolve(kept.get(key)),
  delete: (key: string) => Promise.resolve(kept.delete(key)),
}

// The store reads these while it is created, and these tests run without a browser.
vi.stubGlobal('location', { search: '', hash: '', pathname: '/' })
vi.stubGlobal('window', globalThis)
vi.stubGlobal('addEventListener', () => undefined)
vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} })
vi.stubGlobal('document', { hasFocus: () => true })
vi.stubGlobal('caches', {
  has: () => Promise.resolve(kept.size > 0),
  open: () => Promise.resolve(cache),
  delete: () => Promise.resolve(kept.clear()),
})
const { useStore } = await import('@/store')
const { followShared, forgetOldShared } = await import('./shared')

/** As sw.js leaves it. */
function share(at: number): void {
  const headers = { 'X-At': String(at) }
  const file = { ...headers, 'X-Name': encodeURIComponent('Schermafbeelding één.png') }
  kept.set(
    '/share/0',
    new Response('pixels', { headers: { ...file, 'Content-Type': 'image/png' } }),
  )
  kept.set('/share/text', new Response('Look', { headers }))
}

beforeEach(() => {
  kept.clear()
  useStore.setState({ dialog: null, loaded: false })
})

it('asks for a chat once the chats are there, and keeps nothing', async () => {
  share(Date.now())
  followShared()
  await vi.waitFor(() => expect(kept.size).toBe(0))
  expect(useStore.getState().dialog).toBeNull()
  useStore.setState({ loaded: true })
  await vi.waitFor(() => expect(useStore.getState().dialog).not.toBeNull())
  const dialog = useStore.getState().dialog
  if (dialog?.type !== 'mail-share' || !('files' in dialog.share)) throw new Error('no files')
  expect(dialog.share.text).toBe('Look')
  expect(dialog.share.files.map((f) => [f.name, f.type, f.size])).toEqual([
    ['Schermafbeelding één.png', 'image/png', 6],
  ])
})

it('drops what was shared long ago', async () => {
  share(Date.now() - 2 * 60 * 60_000)
  useStore.setState({ loaded: true })
  followShared()
  await vi.waitFor(() => expect(kept.size).toBe(0))
  await new Promise((r) => setTimeout(r))
  expect(useStore.getState().dialog).toBeNull()
})

it('drops after an hour what nobody signed in to take', async () => {
  vi.useFakeTimers()
  share(Date.now())
  const stop = forgetOldShared()
  await vi.advanceTimersByTimeAsync(59 * 60_000)
  expect(kept.size).toBe(2)
  await vi.advanceTimersByTimeAsync(3 * 60_000)
  expect(kept.size).toBe(0)
  stop()
  vi.useRealTimers()
})
