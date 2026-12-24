import { beforeEach, describe, expect, it, vi } from 'vitest'
import { columnsOf, findGifs, isFavourite, noteGif, toggleFavourite } from './gifs'

const searchGifs = vi.hoisted(() => vi.fn())
vi.mock('./helper', () => ({ searchGifs }))

const gif = (id: string, height = 100) => ({ id, title: id, preview: 'data:', width: 100, height })
const kept = new Map<string, string>()
const recent = (): string[] =>
  (JSON.parse(kept.get('atrium.gifs') ?? '{}') as { recent: { id: string }[] }).recent.map(
    (g) => g.id,
  )

beforeEach(() => {
  kept.clear()
  searchGifs.mockReset()
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => kept.get(k) ?? null,
    setItem: (k: string, v: string) => void kept.set(k, v),
  })
})

describe('the GIFs you use', () => {
  it('has the last one first, and each only once', async () => {
    for (const id of ['a', 'b', 'a']) await noteGif(gif(id))
    expect(recent()).toEqual(['a', 'b'])
  })

  it('keeps no pictures in localStorage', async () => {
    await noteGif(gif('a'))
    expect(kept.get('atrium.gifs')).not.toContain('data:')
  })

  it('forgets the oldest', async () => {
    for (let i = 0; i < 30; i += 1) await noteGif(gif(`g${i}`))
    expect(recent()).toHaveLength(24)
    expect(recent()[0]).toBe('g29')
  })

  it('keeps a favourite until you take it away', () => {
    expect(toggleFavourite(gif('a'))).toBe(true)
    expect(isFavourite('a')).toBe(true)
    expect(toggleFavourite(gif('a'))).toBe(false)
    expect(isFavourite('a')).toBe(false)
  })

  it('starts anew when what is stored is broken', () => {
    kept.set('atrium.gifs', '{"favourites":[{"id":1}],"recent":"x"')
    expect(isFavourite('1')).toBe(false)
  })
})

describe('findGifs', () => {
  it('asks the same thing once, but again after it failed', async () => {
    searchGifs.mockRejectedValueOnce(new Error('offline')).mockResolvedValue([gif('a')])
    await expect(findGifs('cat')).rejects.toThrow('offline')
    await findGifs('cat')
    await findGifs('cat')
    expect(searchGifs).toHaveBeenCalledTimes(2)
  })
})

describe('columnsOf', () => {
  it('puts the next one in the shortest column', () => {
    const list = [gif('a', 300), gif('b', 100), gif('c', 100), gif('d', 100)]
    expect(columnsOf(list, 2).map((c) => c.map((g) => g.id))).toEqual([['a'], ['b', 'c', 'd']])
  })
})
