import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { later, loadLater } from './later'

const Hello = ({ name }: { name: string }) => createElement('p', null, `Hello ${name}`)

afterEach(() => vi.unstubAllGlobals())

describe('later', () => {
  it('shows nothing until the code is there, and the screen at once after that', async () => {
    vi.stubGlobal('requestIdleCallback', (run: () => void) => run())
    const load = vi.fn(async () => Hello)
    const Screen = later(load)
    expect(renderToStaticMarkup(createElement(Screen, { name: 'you' }))).toBe('')
    expect(load).not.toHaveBeenCalled()
    loadLater()
    await vi.waitFor(() =>
      expect(renderToStaticMarkup(createElement(Screen, { name: 'you' }))).toBe('<p>Hello you</p>'),
    )
    expect(load).toHaveBeenCalledTimes(1)
  })

  it('goes on with the next screen when one cannot be loaded', async () => {
    vi.stubGlobal('requestIdleCallback', (run: () => void) => run())
    later(() => Promise.reject(new Error('gone')))
    const load = vi.fn(async () => Hello)
    later(load)
    loadLater()
    await vi.waitFor(() => expect(load).toHaveBeenCalledTimes(1))
  })
})
