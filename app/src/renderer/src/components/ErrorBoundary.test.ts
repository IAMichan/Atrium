import { createElement, type ReactNode } from 'react'
import { expect, it, vi } from 'vitest'

// The store reads these while it is created, and this test runs without a browser.
vi.stubGlobal('location', { search: '' })
vi.stubGlobal('window', globalThis)
vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} })
const { ErrorBoundary } = await import('./ErrorBoundary')

type Props = ConstructorParameters<typeof ErrorBoundary>[0]

/** What React does with a boundary, without a page to draw in. */
function mount(props: Props) {
  let current = props
  const boundary = new ErrorBoundary(props)
  const merge = (next: object | null): void => {
    boundary.state = { ...boundary.state, ...next }
  }
  boundary.setState = ((next: object) => merge(next)) as typeof boundary.setState
  return {
    fail: () => merge(ErrorBoundary.getDerivedStateFromError()),
    draw(next: Partial<Props> = {}): ReactNode {
      current = { ...current, ...next }
      Object.assign(boundary, { props: current })
      merge(ErrorBoundary.getDerivedStateFromProps(current, boundary.state))
      return boundary.render()
    },
  }
}

const page = createElement('p', null, 'The page')

it('draws what is in it, and the fallback once that broke', () => {
  let again: (() => void) | undefined
  const b = mount({ children: page, fallback: (retry) => ((again = retry), 'Broken') })
  expect(b.draw()).toBe(page)
  b.fail()
  expect(b.draw()).toBe('Broken')
  again?.()
  expect(b.draw()).toBe(page)
})

it('leaves out a part without a fallback', () => {
  const b = mount({ children: page })
  b.fail()
  expect(b.draw()).toBeNull()
})

it('tries again by itself for another chat, not for the same one', () => {
  const b = mount({ children: page, fallback: () => 'Broken', resetKey: 'chat 1' })
  b.fail()
  expect(b.draw({ resetKey: 'chat 1' })).toBe('Broken')
  expect(b.draw({ resetKey: 'chat 2' })).toBe(page)
})
