import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { WebContents } from 'electron'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const temp = vi.hoisted(() => ({ dir: '' }))
vi.mock('electron', () => ({ app: { getPath: () => temp.dir }, session: {}, shell: {}, net: {} }))
const { expectFile } = await import('./mailWebSession')

beforeEach(async () => {
  temp.dir = await mkdtemp(join(tmpdir(), 'atrium-test-'))
})
afterEach(() => rm(temp.dir, { recursive: true, force: true }))

it('takes away the attachments that a crash left behind, and not those of now', async () => {
  const root = join(temp.dir, 'atrium-file')
  await mkdir(join(root, 'file-old'), { recursive: true, mode: 0o700 })
  await writeFile(join(root, 'file-old', 'file'), 'secret')
  const [one, two] = await Promise.all([
    expectFile({} as WebContents, 10),
    expectFile({} as WebContents, 10),
  ])
  const now = await readdir(root)
  expect(now).toHaveLength(2)
  expect(now).not.toContain('file-old')
  await one.stop()
  await two.stop()
  expect(await readdir(root)).toEqual([])
})
