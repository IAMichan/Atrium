import { afterEach, beforeEach, expect, it, vi } from 'vitest'

let heard: (() => void) | undefined
let subscribe: (listener: () => void) => () => void
let read: () => number

vi.mock('react', () => ({
  useSyncExternalStore: (s: typeof subscribe, get: typeof read) => {
    subscribe = s
    read = get
    return get()
  },
}))

const page = {
  visibilityState: 'visible',
  addEventListener: (_: string, l: () => void) => (heard = l),
  removeEventListener: () => (heard = undefined),
}
const show = (visibilityState: string): void => {
  page.visibilityState = visibilityState
  heard?.()
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('document', page)
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('stands still while the window is hidden and is right at once when it is back', async () => {
  const { useNow } = await import('./useNow')
  useNow()
  const redraw = vi.fn()
  const stop = subscribe(redraw)
  vi.advanceTimersByTime(30_000)
  expect(redraw).toHaveBeenCalledTimes(2)

  show('hidden')
  vi.advanceTimersByTime(600_000)
  expect(redraw).toHaveBeenCalledTimes(2)

  show('visible')
  expect(redraw).toHaveBeenCalledTimes(3)
  expect(read()).toBe(Date.now())
  vi.advanceTimersByTime(15_000)
  expect(redraw).toHaveBeenCalledTimes(4)

  stop()
  expect(heard).toBeUndefined()
  expect(vi.getTimerCount()).toBe(0)
})

it('is right at once for the first that shows a time after a while without', async () => {
  const { useNow } = await import('./useNow')
  useNow()
  subscribe(() => undefined)()
  vi.advanceTimersByTime(3_600_000)
  const stop = subscribe(() => undefined)
  expect(read()).toBe(Date.now())
  stop()
})
