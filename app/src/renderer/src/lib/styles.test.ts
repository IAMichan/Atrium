import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const SRC = new URL('../', import.meta.url)
const STYLES = new URL('styles/', SRC)

const read = (url: URL): string => readFileSync(url, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
const sheets = readdirSync(STYLES).filter((name) => name.endsWith('.css'))
const css = sheets.map((name) => read(new URL(name, STYLES))).join('\n')

const code = readdirSync(SRC, { recursive: true, encoding: 'utf8' })
  .filter((name) => /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name))
  .map((name) => readFileSync(new URL(name.replaceAll('\\', '/'), SRC), 'utf8'))
  .join('\n')

describe('the stylesheets', () => {
  it('only use variables that exist', () => {
    const made = new Set([
      ...[...css.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]),
      ...[...code.matchAll(/['"`](--[\w-]+)['"`]/g)].map((m) => m[1]),
    ])
    const used = [...css.matchAll(/var\((--[\w-]+)\)/g)].map((m) => m[1])
    expect(used.length).toBeGreaterThan(100)
    expect([...new Set(used)].filter((name) => !made.has(name))).toEqual([])
  })

  // A rule on :root[data-variant] wins from every `.dialog .btn` and from the sizes for touch.
  it('keep the basic controls of a look as light as those of base.css', () => {
    const looks = read(new URL('zinc.css', STYLES)) + read(new URL('infaris.css', STYLES))
    const heavy = looks
      .split(/[{}]/)
      .map((part) => part.trim())
      .filter((part) =>
        /^:root\S*\s+(textarea)?\.(btn|icon-btn|input|menu-item|palette-row|inbox-search)[\w.-]*(:hover|:active)?(:not\(:disabled\))?$/.test(
          part,
        ),
      )
    expect(heavy).toEqual([])
  })
})
