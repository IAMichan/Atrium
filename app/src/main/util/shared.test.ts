import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { describe, expect, it } from 'vitest'
import { sharedFrom, typeOf } from './shared'

const exe = resolve('/apps/Atrium')
const a = resolve('/pictures/Screenshot 1.png')
const b = resolve('/pictures/b.pdf')

describe('sharedFrom', () => {
  it('takes the files, also when Chromium moved the switches', () => {
    expect(sharedFrom([exe, '--share', a, b])).toEqual([a, b])
    expect(sharedFrom([exe, '--share', '--allow-file-access-from-files', a])).toEqual([a])
  })
  it('takes addresses and paths from Open with on Linux', () => {
    const argv = [exe, '--no-sandbox', pathToFileURL(a).href, b, 'mailto:a@example.com']
    expect(sharedFrom(argv, true)).toEqual([a, b])
    expect(sharedFrom([exe, 'file:%', 'https://example.com/a.png'], true)).toEqual([])
  })
  it('takes nothing without the flag, and only whole paths', () => {
    expect(sharedFrom([exe, a])).toEqual([])
    expect(sharedFrom([exe, '--share', 'b.pdf', 'mailto:a@example.com'])).toEqual([])
  })
})

it('typeOf goes by the ending', () => {
  expect(typeOf('x/Shot.PNG')).toBe('image/png')
  expect(typeOf('x/thing')).toBe('application/octet-stream')
})
