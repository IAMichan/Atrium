import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { networkInfo } from './networks'

/** What the app and the core both hold has to be the same: these read the source of both. */
const app = (name: string): string => readFileSync(new URL(name, import.meta.url), 'utf8')
const core = (name: string): string => app(`../../../../../core/internal/${name}`)

/** The one pattern that find gets out of a source. */
function pattern(source: string, find: RegExp): string {
  const found = find.exec(source)?.[1]
  if (!found) throw new Error(`${String(find)} is not in the source`)
  return found
}

describe('the app and the core', () => {
  it('see the same subjects as an answer', () => {
    expect(pattern(app('mail.ts'), /withPrefix\(subject, 'Re:', \/(.+)\/i\)/)).toBe(
      pattern(core('model/text.go'), /isReply = regexp\.MustCompile\(`\(\?i\)(.+)`\)/),
    )
  })

  it('know the same mail providers where everybody can have an address', () => {
    expect(pattern(app('mailPeople.ts'), /PUBLIC_MAIL =\s+\/(.+)\/\n/)).toBe(
      pattern(core('mail/insight.go'), /freeMail = regexp\.MustCompile\(`(.+)`\)/),
    )
  })

  it('give a network the same name, letter and color', () => {
    const list = [
      ...core('networks/networks.go').matchAll(
        /ID: "(\w+)",\s*Name: "([^"]+)",\s*Letter: "(\w)",\s*Color: "(#\w+)"/g,
      ),
    ]
    expect(list.length).toBeGreaterThan(10)
    for (const [, id = '', name, letter, color] of list)
      expect(networkInfo({}, id)).toEqual({ id, name, letter, color })
  })
})
