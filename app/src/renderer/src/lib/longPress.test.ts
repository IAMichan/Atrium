import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { watchLongPress } from './longPress'

/** Stands in for the document and for a chat in it: events reach both in one step. */
class Target extends EventTarget {
  closest = (): this => this
}

let page: Target
let menus: number
let clicks: number
let stop: () => void

const touch = (type: string, x = 10, y = 10, pointerType = 'touch'): void => {
  page.dispatchEvent(
    Object.assign(new Event(type), {
      clientX: x,
      clientY: y,
      pointerId: 1,
      isPrimary: true,
      pointerType,
    }),
  )
}
const click = (): void => {
  const event = new Event('click', { cancelable: true })
  page.dispatchEvent(event)
  if (!event.defaultPrevented) clicks += 1
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('MouseEvent', Event)
  page = new Target()
  menus = 0
  clicks = 0
  page.addEventListener('contextmenu', () => (menus += 1))
  stop = watchLongPress(page as unknown as Document)
})

afterEach(() => {
  stop()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('watchLongPress', () => {
  it('opens the menu, and letting go does not open the chat', () => {
    touch('pointerdown')
    vi.advanceTimersByTime(600)
    touch('pointerup')
    click()
    expect([menus, clicks]).toEqual([1, 0])
    touch('pointerdown')
    touch('pointerup')
    click()
    expect([menus, clicks]).toEqual([1, 1])
  })

  it('leaves scrolling, a tap and the mouse alone', () => {
    touch('pointerdown')
    touch('pointermove', 10, 40)
    vi.advanceTimersByTime(600)
    touch('pointerdown')
    touch('pointerup')
    vi.advanceTimersByTime(600)
    touch('pointerdown', 10, 10, 'mouse')
    vi.advanceTimersByTime(600)
    expect(menus).toBe(0)
  })

  it('does not open a second menu where the browser sent its own', () => {
    touch('pointerdown')
    page.dispatchEvent(new Event('contextmenu'))
    vi.advanceTimersByTime(600)
    expect(menus).toBe(1)
  })
})
