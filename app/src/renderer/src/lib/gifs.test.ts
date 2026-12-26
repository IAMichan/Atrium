import { beforeEach, describe, expect, it, vi } from 'vitest'
import { columnsOf, findGifs, isFavourite, noteGif, previewOf, toggleFavourite } from './gifs'

const { searchGifs, gifPreview, groups } = vi.hoisted(() => ({
  searchGifs: vi.fn(),
  gifPreview: vi.fn(),
  groups: new Map<string, unknown>(),
}))
vi.mock('./gifPreviews', () => ({
  gifPreviews: () => Promise.resolve(undefined),
  gifGroups: (_mode: string, act: (db: unknown) => unknown) =>
    Promise.resolve(
      act({
        get: (key: string) => groups.get(key),
        put: (value: unknown, key: string) => groups.set(key, value),
      }),
    ),
}))
vi.mock('./helper', () => ({ searchGifs, gifPreview }))

const gif = (id: string, height = 100) => ({ id, title: id, preview: 'data:', width: 100, height })
const kept = new Map<string, string>()
const recent = (): string[] =>
  (JSON.parse(kept.get('atrium.gifs') ?? '{}') as { recent: { id: string }[] }).recent.map(
    (g) => g.id,
  )

beforeEach(() => {
  kept.clear()
  groups.clear()
  searchGifs.mockReset()
  gifPreview.mockReset()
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

  it('keeps a group with its pictures, but nothing that was typed', async () => {
    searchGifs.mockImplementation(() => Promise.resolve([{ ...gif('a'), preview: '', from: 'a' }]))
    gifPreview.mockResolvedValue('data:a')
    await findGifs('typed')
    await findGifs('group', true)
    await vi.waitFor(() => expect([...groups.keys()]).toEqual(['group']))
    expect(groups.get('group')).toMatchObject({ gifs: [{ id: 'a', preview: 'data:a' }] })
  })

  it('shows a kept group at once, and renews an older one for the next time', async () => {
    const hours = (n: number) => Date.now() - n * 60 * 60_000
    groups.set('new', { at: hours(0.5), gifs: [gif('old')] })
    expect(await findGifs('new', true)).toMatchObject([{ id: 'old' }])
    expect(searchGifs).not.toHaveBeenCalled()

    searchGifs.mockResolvedValue([gif('fresh')])
    groups.set('stale', { at: hours(5), gifs: [gif('old')] })
    expect(await findGifs('stale', true)).toMatchObject([{ id: 'old' }])
    await vi.waitFor(async () =>
      expect(await findGifs('stale', true)).toMatchObject([{ id: 'fresh' }]),
    )

    groups.set('ancient', { at: hours(24 * 30), gifs: [gif('old')] })
    expect(await findGifs('ancient', true)).toMatchObject([{ id: 'fresh' }])
  })
})

describe('previewOf', () => {
  const later = (id: string) => ({ ...gif(id), preview: '', from: id })

  it('fetches a few at once, and skips what is no longer wanted', async () => {
    const answers: (() => void)[] = []
    gifPreview.mockImplementation(
      (from: string) => new Promise((resolve) => answers.push(() => resolve(`data:${from}`))),
    )
    const gifs = Array.from({ length: 15 }, (_, i) => later(`g${i}`))
    const all = Promise.all(gifs.map((g) => previewOf(g, () => g.id !== 'g13')))
    expect(gifPreview).toHaveBeenCalledTimes(12)
    answers.forEach((answer) => answer())
    await vi.waitFor(() => expect(gifPreview).toHaveBeenCalledTimes(14))
    answers.slice(12).forEach((answer) => answer())
    expect((await all).slice(12)).toEqual(['data:g12', '', 'data:g14'])
  })

  it('fetches what shows before what is only kept, and each once', async () => {
    const answers: (() => void)[] = []
    gifPreview.mockImplementation(
      (from: string) => new Promise((resolve) => answers.push(() => resolve(`data:${from}`))),
    )
    const ahead = Array.from({ length: 13 }, (_, i) => previewOf(later(`a${i}`)))
    const shown = [previewOf(later('s'), () => true), previewOf(later('a0'), () => true)]
    answers[0]?.()
    await vi.waitFor(() => expect(gifPreview).toHaveBeenCalledTimes(13))
    expect(gifPreview).toHaveBeenLastCalledWith('s')
    answers.forEach((answer) => answer())
    await vi.waitFor(() => expect(gifPreview).toHaveBeenCalledTimes(14))
    answers[13]?.()
    await Promise.all(ahead)
    expect(await Promise.all(shown)).toEqual(['data:s', 'data:a0'])
  })

  it('stays with the GIF, and can be tried again after it failed', async () => {
    gifPreview.mockRejectedValueOnce(new Error('offline')).mockResolvedValue('data:a')
    const a = later('a')
    await expect(previewOf(a)).rejects.toThrow('offline')
    await previewOf(a)
    expect(await previewOf(a)).toBe('data:a')
    expect(gifPreview).toHaveBeenCalledTimes(2)
  })
})

describe('columnsOf', () => {
  it('puts the next one in the shortest column', () => {
    const list = [gif('a', 300), gif('b', 100), gif('c', 100), gif('d', 100)]
    expect(columnsOf(list, 2).map((c) => c.map((g) => g.id))).toEqual([['a'], ['b', 'c', 'd']])
  })
})
