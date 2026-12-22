// node --test scripts/
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { newestBeta, nextBeta } from './next-version.mjs'
import { releaseNotes } from './release-notes.mjs'

test('the first release is 0.1.0', () => {
  assert.equal(nextBeta('minor', []), '0.1.0-beta.1')
  assert.equal(nextBeta('patch', ['v0.1.0-beta.3'], true), '0.1.0-beta.4')
})
test('a beta is followed by the next beta of the same version', () => {
  const tags = ['v0.1.0', 'v0.2.0-beta.1', 'v0.2.0-beta.10', 'v0.2.0-beta.9']
  assert.equal(nextBeta('minor', tags), '0.2.0-beta.11')
  assert.equal(nextBeta('patch', tags), '0.1.1-beta.1')
})
test('an automatic beta never goes below a beta that is out', () => {
  assert.equal(nextBeta('patch', ['v0.1.0', 'v0.2.0-beta.1'], true), '0.2.0-beta.2')
  assert.equal(nextBeta('minor', ['v0.1.0', 'v0.1.1-beta.1'], true), '0.2.0-beta.1')
  // That beta became stable: start counting from there.
  assert.equal(nextBeta('patch', ['v0.2.0', 'v0.2.0-beta.7'], true), '0.2.1-beta.1')
})
test('versions are compared as numbers', () => {
  assert.equal(nextBeta('patch', ['v0.9.0', 'v0.10.0']), '0.10.1-beta.1')
  assert.equal(nextBeta('major', ['v0.9.0', 'v0.10.0']), '1.0.0-beta.1')
})
test('a pushed beta tag sets the version', () => {
  assert.equal(nextBeta('v2.0.0-beta.1', ['v1.0.0', 'v2.0.0-beta.1']), '2.0.0-beta.1')
  assert.throws(() => nextBeta('v1.0.0-beta.2', ['v1.0.0']), /already released/)
  assert.throws(() => nextBeta('v1.0.0; rm -rf /', []), /Not a version/)
})
test('stable follows the newest beta that is not released yet', () => {
  const tags = ['v0.1.0', 'v0.2.0-beta.9', 'v0.2.0-beta.10', 'v0.1.0-beta.12']
  assert.deepEqual(newestBeta(tags), { beta: '0.2.0-beta.10', stable: '0.2.0' })
  assert.equal(newestBeta([...tags, 'v0.2.0']), null)
  assert.equal(newestBeta([...tags, 'v0.3.0']), null)
  assert.equal(newestBeta(['banana', 'v1.0.0-rc.1']), null)
})
test('the notes link every file and mark a beta', () => {
  const make = (tag) =>
    releaseNotes({ tag, repo: 'o/r', sizeOf: () => 134_400_000, changes: '## Changes' })
  const stable = make('v1.0.0')
  for (const f of [
    'mac-arm64.dmg',
    'mac-arm64.zip',
    'mac-x64.dmg',
    'win-x64.exe',
    'win-x64.msi',
    'win-x64-portable.exe',
    'linux-x64.AppImage',
    'linux-x64.deb',
  ])
    assert.ok(stable.includes(`releases/download/v1.0.0/Atrium-${f}"`), f)
  assert.ok(
    stable.includes('134 MB') &&
      stable.indexOf('## Changes') < stable.indexOf('## Installing') &&
      !stable.includes('This is a beta'),
  )
  assert.ok(make('v1.0.0-beta.1').startsWith('> **This is a beta**'))
})
