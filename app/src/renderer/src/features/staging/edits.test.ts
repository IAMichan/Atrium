import { describe, expect, it } from 'vitest'
import {
  boxOf,
  commit,
  dragBox,
  filterOf,
  hasHd,
  labelAt,
  NO_EDITS,
  redo,
  savedAs,
  sizeAfter,
  smaller,
  undo,
  withFilter,
  type Edit,
} from './edits'

const size = { width: 400, height: 300 }
const label = (x: number, y: number): Edit => ({
  type: 'label',
  x,
  y,
  text: 'a',
  color: '#fff',
  size: 20,
})

describe('changes to a photo', () => {
  it('can be undone and done again, until something new is done', () => {
    const one = commit(NO_EDITS, [{ type: 'rotate' }])
    const two = commit(one, [...one.now, label(1, 1)])
    expect(undo(two).now).toEqual(one.now)
    expect(redo(undo(two))).toEqual(two)
    expect(undo(NO_EDITS)).toBe(NO_EDITS)
    expect(redo(two)).toBe(two)
    expect(commit(undo(two), []).future).toEqual([])
  })

  it('knows the size after turning and cropping', () => {
    const crop: Edit = { type: 'crop', box: { x: 10, y: 10, width: 50, height: 80 } }
    expect(sizeAfter(size, [{ type: 'rotate' }])).toEqual({ width: 300, height: 400 })
    expect(sizeAfter(size, [crop, { type: 'rotate' }])).toEqual({ width: 80, height: 50 })
  })

  it('gives a plain size for a photo that has its size in getters', () => {
    class Photo {
      get width(): number {
        return 400
      }
      get height(): number {
        return 300
      }
    }
    expect({ ...sizeAfter(new Photo(), []) }).toEqual(size)
  })

  it('keeps a box inside the photo, from any corner', () => {
    expect(boxOf({ x: 500, y: 50 }, { x: 100, y: -20 }, size)).toEqual({
      x: 100,
      y: 0,
      width: 300,
      height: 50,
    })
  })

  it('moves a crop and its sides without leaving the photo or turning inside out', () => {
    const box = { x: 100, y: 100, width: 100, height: 100 }
    expect(dragBox(box, 'move', { x: 900, y: -900 }, size, 20)).toEqual({ ...box, x: 300, y: 0 })
    expect(dragBox(box, 'se', { x: -900, y: 900 }, size, 20)).toEqual({
      x: 100,
      y: 100,
      width: 20,
      height: 200,
    })
    expect(dragBox(box, 'w', { x: -30, y: 50 }, size, 20)).toEqual({ ...box, x: 70, width: 130 })
  })

  it('finds the top label, but none from before a crop or turn', () => {
    const width = (): number => 20
    expect(labelAt([label(50, 50), label(55, 50)], { x: 52, y: 50 }, width)).toBe(1)
    expect(labelAt([label(50, 50)], { x: 90, y: 50 }, width)).toBeNull()
    expect(labelAt([label(50, 50), { type: 'rotate' }], { x: 50, y: 50 }, width)).toBeNull()
  })

  it('has one filter at most, below everything that is drawn', () => {
    const cool = withFilter([label(1, 1)], 'cool')
    expect(cool).toEqual([{ type: 'filter', name: 'cool' }, label(1, 1)])
    const film = withFilter(cool, 'film')
    expect(film).toHaveLength(2)
    expect(filterOf(film)).toBe('film')
    expect(withFilter(film, null)).toEqual([label(1, 1)])
    expect(filterOf([label(1, 1)])).toBeNull()
    expect(sizeAfter(size, film)).toEqual(size)
  })

  it('makes a large photo smaller without HD, in the same shape, and leaves a small one', () => {
    expect(hasHd({ width: 3000, height: 4000 })).toBe(true)
    expect(smaller({ width: 3000, height: 4000 })).toEqual({ width: 1200, height: 1600 })
    expect(hasHd({ width: 1600, height: 900 })).toBe(false)
    expect(smaller(size)).toEqual(size)
  })

  it('gives the changed file a name that fits its kind', () => {
    expect(savedAs({ name: 'a.b.jpeg', type: 'image/jpeg' }).name).toBe('a.b.jpeg')
    expect(savedAs({ name: 'a.webp', type: 'image/webp' })).toEqual({
      name: 'a.png',
      type: 'image/png',
    })
    expect(savedAs({ name: 'a.avif', type: 'image/avif' }).name).toBe('a.jpg')
  })
})
