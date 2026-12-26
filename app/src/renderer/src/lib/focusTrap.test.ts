import { describe, expect, it, vi } from 'vitest'
import { tabTarget, trapTab } from './focusTrap'

const stops = ['first', 'middle', 'last']
const go = (active: string | null, back = false, inside = true, list = stops): string | null =>
  tabTarget(list, 'panel', active, inside, back)

describe('tabTarget', () => {
  it('goes round at both ends', () => {
    expect(go('last')).toBe('first')
    expect(go('first', true)).toBe('last')
  })

  it('leaves the rest to the browser', () => {
    expect(go('middle')).toBeNull()
    expect(go('middle', true)).toBeNull()
    expect(go('panel')).toBeNull()
  })

  it('does not leave backwards from the panel itself', () => {
    expect(go('panel', true)).toBe('last')
  })

  it('comes back when the focus got lost', () => {
    expect(go(null, false, false)).toBe('first')
    expect(go(null, true, false)).toBe('last')
  })

  it('stays on a panel with nothing to focus', () => {
    expect(go('panel', false, true, [])).toBe('panel')
  })
})

describe('trapTab', () => {
  it('leaves Tab alone in a menu that a panel opened outside of itself', () => {
    const inMenu = {}
    vi.stubGlobal('document', { activeElement: inMenu })
    const button = { tabIndex: 0, getClientRects: () => [{}], focus: vi.fn() }
    const panel = { contains: () => false, querySelectorAll: () => [button] }
    const preventDefault = vi.fn()
    trapTab(
      {
        key: 'Tab',
        shiftKey: false,
        target: Object.assign(inMenu, { closest: () => null }) as unknown as EventTarget,
        preventDefault,
      },
      panel as unknown as HTMLElement,
    )
    vi.unstubAllGlobals()
    expect(button.focus).not.toHaveBeenCalled()
    expect(preventDefault).not.toHaveBeenCalled()
  })
})
