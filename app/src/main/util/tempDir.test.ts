import { chmod, lstat, mkdir, mkdtemp, rm, symlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { privateTemp } from './tempDir'

let root = ''
beforeEach(async () => void (root = await mkdtemp(join(tmpdir(), 'atrium-test-'))))
afterEach(() => rm(root, { recursive: true, force: true }))

it('uses the same folder again', async () => {
  expect(await privateTemp(root, 'a')).toBe(join(root, 'a'))
  expect(await privateTemp(root, 'a')).toBe(join(root, 'a'))
})

it.skipIf(process.platform === 'win32')('takes no folder that others can get at', async () => {
  await mkdir(join(root, 'open'))
  await chmod(join(root, 'open'), 0o777)
  await symlink(tmpdir(), join(root, 'link'))
  for (const name of ['open', 'link']) {
    const dir = await privateTemp(root, name)
    expect(dir).not.toBe(join(root, name))
    expect((await lstat(dir)).mode & 0o777).toBe(0o700)
  }
})
