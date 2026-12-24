// Signs the list of checksums of a release, so that the app only installs what the owner of the key
// released. Somebody who can change a release on GitHub cannot make that signature.
//   node scripts/sign-release.mjs key <file>                 make a key pair, once
//   node scripts/sign-release.mjs sign <folder> <version>    with the key in UPDATE_SIGNING_KEY
//   node scripts/sign-release.mjs verify <folder> <version>
// The app has the public keys in app/src/shared/updateKeys.json. It checks the same text in
// app/src/main/util/updateFiles.ts. How to is in docs/releases.md.
import { createPrivateKey, createPublicKey, generateKeyPairSync, sign, verify } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const KEYS = join(ROOT, 'app/src/shared/updateKeys.json')

/** The version is in it, so an old list cannot be put under a new release. */
export const signedText = (version, sums) => Buffer.from(`atrium-release v${version}\n${sums}`)

const publicText = (key) => key.export({ type: 'spki', format: 'der' }).toString('base64')

export function makeKey() {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519')
  return {
    secret: privateKey.export({ type: 'pkcs8', format: 'der' }).toString('base64'),
    open: publicText(publicKey),
  }
}

/** The signature, or null when the app has no key yet and there is none to sign with. */
export function signSums(sums, version, secret, keys) {
  if (!secret) {
    if (keys.length) throw new Error('UPDATE_SIGNING_KEY is empty, and the app only takes signed updates')
    return null
  }
  const key = createPrivateKey({ key: Buffer.from(secret.trim(), 'base64'), type: 'pkcs8', format: 'der' })
  if (!keys.includes(publicText(createPublicKey(key)))) {
    throw new Error('UPDATE_SIGNING_KEY does not belong to a key in updateKeys.json')
  }
  return sign(null, signedText(version, sums), key).toString('base64')
}

export const checkSums = (sums, version, signature, keys) =>
  keys.some((key) =>
    verify(
      null,
      signedText(version, sums),
      createPublicKey({ key: Buffer.from(key, 'base64'), type: 'spki', format: 'der' }),
      Buffer.from(signature.trim(), 'base64'),
    ),
  )

function main([command, target, version]) {
  const keys = JSON.parse(readFileSync(KEYS, 'utf8'))
  if (command === 'key' && target) {
    const file = resolve(target)
    if (!relative(ROOT, file).startsWith('..') && !/^[a-z]:/i.test(relative(ROOT, file))) {
      throw new Error('Choose a file outside of the repository')
    }
    const { secret, open } = makeKey()
    writeFileSync(file, `${secret}\n`, { mode: 0o600, flag: 'wx' })
    writeFileSync(KEYS, `${JSON.stringify([...keys, open], null, 2)}\n`)
    console.log(`The secret key is in ${file}. Store it in your vault and as UPDATE_SIGNING_KEY in the`)
    console.log('environment "release" on GitHub, then delete the file. The public key is in updateKeys.json.')
    return
  }
  if (!version || !['sign', 'verify'].includes(command)) throw new Error('See the top of this file')
  const sums = readFileSync(join(target, 'SHA256SUMS'), 'utf8')
  const file = join(target, 'SHA256SUMS.sig')
  if (command === 'sign') {
    const signature = signSums(sums, version, process.env.UPDATE_SIGNING_KEY, keys)
    if (signature) writeFileSync(file, `${signature}\n`)
    console.log(signature ? 'signed' : '::warning::There is no key yet, so this release is not signed')
  } else if (!keys.length) {
    console.log('there is no key yet, so nothing to check')
  } else if (checkSums(sums, version, readFileSync(file, 'utf8'), keys)) {
    console.log('the signature is good')
  } else throw new Error('The signature is wrong')
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    main(process.argv.slice(2))
  } catch (error) {
    console.error(`::error::${error.message}`)
    process.exit(1)
  }
}
