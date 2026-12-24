import assert from 'node:assert/strict'
import { test } from 'node:test'
import { checkSums, makeKey, signSums } from './sign-release.mjs'

const sums = `${'a'.repeat(64)}  Atrium-win-x64.exe\n`

test('a signature is for one list and one version', () => {
  const { secret, open } = makeKey()
  const signature = signSums(sums, '1.2.3', secret, [open])
  assert.ok(checkSums(sums, '1.2.3', signature, [makeKey().open, open]))
  assert.ok(!checkSums(sums, '1.2.4', signature, [open]))
  assert.ok(!checkSums(sums.replace('a', 'b'), '1.2.3', signature, [open]))
  assert.ok(!checkSums(sums, '1.2.3', signature, [makeKey().open]))
  assert.ok(!checkSums(sums, '1.2.3', '', [open]))
})

test('a release that the app would refuse is not made', () => {
  const { secret, open } = makeKey()
  assert.throws(() => signSums(sums, '1.2.3', '', [open]), /empty/)
  assert.throws(() => signSums(sums, '1.2.3', secret, [makeKey().open]), /belong/)
  assert.equal(signSums(sums, '1.2.3', '', []), null)
})
