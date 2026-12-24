import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { markFromInternet, quarantine } from './fromInternet'

it('says when it came', () => {
  expect(quarantine(0x65000000 * 1000)).toBe('0081;65000000;Atrium;')
})

it('leaves the file as it is', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'atrium-test-'))
  const file = join(dir, 'a.docx')
  await writeFile(file, 'x')
  await markFromInternet(file, 'linux')
  expect(await readdir(dir)).toEqual(['a.docx'])
  await markFromInternet(join(dir, 'missing', 'b'), 'win32') // a disk that cannot keep it
  await markFromInternet(file)
  expect(await readFile(file, 'utf8')).toBe('x')
  await rm(dir, { recursive: true, force: true })
})
