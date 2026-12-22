import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { BUNDLE_ID, cleanStaging, prepareBundle, swapBundle, type SwapTools } from './macSwap'

const ZIP = 'a zip of the new app'
const sha256 = createHash('sha256').update(ZIP).digest('hex')

let parent: string
let bundle: string

beforeEach(async () => {
  parent = await mkdtemp(join(tmpdir(), 'atrium-swap-'))
  bundle = join(parent, 'Atrium.app')
  await mkdir(bundle)
  await writeFile(join(bundle, 'version'), 'old')
})
afterEach(() => rm(parent, { recursive: true, force: true }))

/** Stands in for codesign, plutil and ditto. */
function fakes(over: { id?: string; version?: string; badSignature?: boolean } = {}): SwapTools {
  return {
    run: async (command, args) => {
      if (command.endsWith('codesign') && over.badSignature) throw new Error('invalid signature')
      if (command.endsWith('ditto')) {
        const app = join(args[2]!, 'Atrium.app')
        await mkdir(app, { recursive: true })
        await writeFile(join(app, 'version'), 'new')
      }
      if (args[1] === 'CFBundleIdentifier') return `${over.id ?? BUNDLE_ID}\n`
      if (args[1] === 'CFBundleShortVersionString') return `${over.version ?? '2.0.0'}\n`
      return ''
    },
  }
}

const prepare = (tools: SwapTools, over: object = {}) =>
  prepareBundle(
    {
      bundle,
      version: '2.0.0',
      current: '1.0.0',
      sha256,
      download: (file) => writeFile(file, ZIP),
      ...over,
    },
    tools,
  )
const installed = (): Promise<string> => readFile(join(bundle, 'version'), 'utf8')

describe('Mac update', () => {
  it('prepares beside the app, then swaps, and cleans up at the next start', async () => {
    const staged = await prepare(fakes())
    expect(await installed()).toBe('old')
    await swapBundle(bundle, staged, fakes())
    expect(await installed()).toBe('new')
    await cleanStaging(bundle)
    expect(await readdir(parent)).toEqual(['Atrium.app'])
  })

  it('puts the old app back when the new one cannot take its place', async () => {
    const staged = await prepare(fakes())
    let moves = 0
    const failing: SwapTools = {
      ...fakes(),
      rename: async (from, to) => {
        if (++moves === 2) throw new Error('EPERM')
        await rename(from, to)
      },
    }
    await expect(swapBundle(bundle, staged, failing)).rejects.toThrow('EPERM')
    expect(await installed()).toBe('old')
  })

  it.each([
    ['a wrong checksum', fakes(), { sha256: '0'.repeat(64) }, /checksum/],
    ['a broken signature', fakes({ badSignature: true }), {}, /invalid signature/],
    ['another app', fakes({ id: 'com.example.other' }), {}, /not Atrium/],
    ['another version', fakes({ version: '1.9.0' }), {}, /unexpected version/],
    ['a downgrade', fakes(), { version: '0.9.0' }, /not newer/],
    ['the same version', fakes(), { version: '1.0.0' }, /not newer/],
  ])('refuses %s and leaves nothing behind', async (_name, tools, over, message) => {
    await expect(prepare(tools, over)).rejects.toThrow(message)
    expect(await installed()).toBe('old')
    expect(await readdir(parent)).toEqual(['Atrium.app'])
  })

  it('checks the signature again before it swaps', async () => {
    const staged = await prepare(fakes())
    await expect(swapBundle(bundle, staged, fakes({ badSignature: true }))).rejects.toThrow()
    expect(await installed()).toBe('old')
  })
})
