import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const temp = vi.hoisted(() => ({ dir: '' }))
const markFromInternet = vi.hoisted(() => vi.fn(async () => undefined))
vi.mock('electron', () => ({
  app: { getPath: () => temp.dir },
  dialog: {},
  shell: {},
  net: { fetch: async () => new Response('x') },
}))
vi.mock('./util/fromInternet', () => ({ markFromInternet }))
const { t3Files } = await import('./t3code')

beforeEach(async () => {
  temp.dir = await mkdtemp(join(tmpdir(), 'atrium-test-'))
})
afterEach(() => rm(temp.dir, { recursive: true, force: true }))

it('marks the files of others that it hands over as coming from the internet', async () => {
  const baseUrl = 'http://127.0.0.1:4000'
  const core = { baseUrl, token: 't', mediaToken: 'm', version: '1' }
  const url = `${baseUrl}/v1/media/${'a'.repeat(64)}`
  const saved = await t3Files([{ url, name: 'invoice.docm' }], core)
  expect(saved).toHaveLength(1)
  expect(await readFile(saved[0]!, 'utf8')).toBe('x')
  expect(markFromInternet.mock.calls).toEqual([[saved[0]]])
})
