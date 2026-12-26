import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { xchacha20poly1305 } from '@noble/ciphers/chacha.js'
import { hkdf } from '@noble/hashes/hkdf.js'
import { sha256 } from '@noble/hashes/sha2.js'
import { concat, fromBase64, proofBind, proofKey, random, toBase64, utf8 } from './crypto'
import { addPasskey, withPasskey } from './passkey'
import type { WebSession } from './session'

// A device with one passkey and a sync server, as far as this page sees them.
const device = { secret: random(32), id: random(16), gives: true, atOnce: true }
interface Kept {
  id: string
  public_key: string
  sealed: string
}
let kept: Kept | null
let ended: string[]

const dataKey = random(32)
const session: WebSession = { token: 't', deviceId: 'd', userId: 'u-1', name: 'devon', dataKey }

/** The same steps as crypt.KeyCheck in the core. */
function keyCheck(): string {
  const key = hkdf(sha256, dataKey, undefined, utf8('atrium-sync/v1/check'), 32)
  const nonce = random(24)
  const sealed = xchacha20poly1305(key, nonce, utf8('check')).encrypt(utf8('atrium'))
  return toBase64(concat(nonce, sealed))
}

const credential = (secret: boolean) => ({
  rawId: device.id.buffer,
  getClientExtensionResults: () => ({
    prf: secret ? { results: { first: device.secret.buffer } } : { enabled: true },
  }),
})

const json = (body: unknown): Response => Response.json(body)

beforeEach(() => {
  kept = null
  ended = []
  device.gives = device.atOnce = true
  vi.stubGlobal('navigator', {
    platform: 'iPhone',
    credentials: {
      create: () => Promise.resolve(credential(device.gives && device.atOnce)),
      get: () => Promise.resolve(credential(device.gives)),
    },
  })
  vi.stubGlobal('fetch', (url: string, init: RequestInit) => {
    const body = JSON.parse((init.body as string | undefined) ?? 'null') as Kept
    if (url === '/v1/challenge') return Promise.resolve(json({ id: 'c', challenge: 'AAAA' }))
    if (url === '/v1/passkey/challenge') return Promise.resolve(json({ challenge: 'AAAA' }))
    if (url === '/v1/passkeys') {
      kept = body
      return Promise.resolve(json(null))
    }
    if (url === '/v1/logout') {
      ended.push(url)
      return Promise.resolve(json(null))
    }
    return Promise.resolve(
      json({
        token: 'new',
        device_id: 'd2',
        user_id: 'u-1',
        key_check: keyCheck(),
        sealed: kept?.sealed,
      }),
    )
  })
})
afterEach(() => vi.unstubAllGlobals())

it('signs in with what it made, and gives the server nothing that opens it', async () => {
  await addPasskey(session)
  expect(kept?.public_key).toBe(toBase64(proofKey(device.secret)))
  const sent = JSON.stringify(kept)
  expect(sent).not.toContain(toBase64(dataKey))
  expect(sent).not.toContain(toBase64(device.secret))
  expect(await withPasskey()).toEqual({ ...session, token: 'new', deviceId: 'd2' })
})

it('asks once more when the device gives the secret only later', async () => {
  device.atOnce = false
  await addPasskey(session)
  expect((await withPasskey()).dataKey).toEqual(dataKey)
})

it('keeps nothing when the device cannot give a secret', async () => {
  device.gives = false
  await expect(addPasskey(session)).rejects.toThrow('cannot open encrypted data')
  expect(kept).toBeNull()
})

it('does not go on with something else than it made', async () => {
  await addPasskey(session)
  if (kept) kept.sealed = toBase64(random(fromBase64(kept.sealed).length))
  await expect(withPasskey()).rejects.toThrow('could not be opened')
  expect(ended).toHaveLength(1)
})

it('covers a request the way the core does', () => {
  expect([...proofBind(utf8('ab'), utf8(''))]).toEqual([0, 0, 0, 2, 97, 98, 0, 0, 0, 0])
})
