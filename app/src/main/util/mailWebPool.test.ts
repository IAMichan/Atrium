import { describe, expect, it } from 'vitest'
import { pagesToEnd } from './mailWebPool'

const page = (id: string, lastUsed: number, more = {}) => ({
  ...{ id, lastUsed, visible: false, busy: false },
  ...more,
})

describe('pagesToEnd', () => {
  it('ends the least recently used ones', () => {
    const pages = [page('a', 3), page('b', 1), page('c', 2)]
    expect(pagesToEnd(pages, 3)).toEqual([])
    expect(pagesToEnd(pages, 3, 1)).toEqual(['b'])
    expect(pagesToEnd(pages, 1)).toEqual(['b', 'c'])
  })
  it('never ends the one on the screen, and one with a mail being written last', () => {
    const pages = [page('a', 1, { visible: true }), page('b', 2, { busy: true }), page('c', 3)]
    expect(pagesToEnd(pages, 2)).toEqual(['c'])
    expect(pagesToEnd(pages, 1)).toEqual(['c', 'b'])
  })
})
