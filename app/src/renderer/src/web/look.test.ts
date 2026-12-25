import { beforeEach, describe, expect, it, vi } from 'vitest'

const kept = new Map<string, string>()
const tab = new Map<string, string>()
const shown = new Map<string, string>()
let darkPhone = true
const storage = (map: Map<string, string>) => ({ getItem: (k: string) => map.get(k) ?? null })
vi.stubGlobal('localStorage', storage(kept))
vi.stubGlobal('sessionStorage', storage(tab))
vi.stubGlobal('window', { matchMedia: () => ({ matches: darkPhone }) })
const style = { cssText: '' }
vi.stubGlobal('document', {
  documentElement: { style, setAttribute: (k: string, v: string) => shown.set(k, v) },
  querySelector: (name: string) => ({
    dataset: { colours: 'ffffff fbf9f5 0f1115 000000' },
    getAttribute: () => '/assets/atrium-1a2b3c4d-ffffff.webmanifest',
    setAttribute: (_: string, v: string) => shown.set(/"(.+)"/.exec(name)?.[1] ?? '', v),
  }),
})
const { showLook } = await import('./look')
const { STASH } = await import('./session-keys')

beforeEach(() => {
  for (const map of [kept, tab, shown]) map.clear()
  style.cssText = ''
  darkPhone = true
})

describe('the look before the app is there', () => {
  it('is light on a dark phone when you chose light, and the other way around', () => {
    kept.set('atrium.prefs', '{"theme":"light"}')
    showLook()
    expect(shown.get('data-theme')).toBe('light')
    expect(shown.get('color-scheme')).toBe('light')
    darkPhone = false
    kept.set('atrium.prefs', '{"theme":"dark"}')
    showLook()
    expect(shown.get('data-theme')).toBe('dark')
  })

  it('follows the phone without a choice', () => {
    showLook()
    expect(shown.get('data-theme')).toBe('dark')
    expect(shown.get('theme-color')).toBe('#0f1115')
    darkPhone = false
    showLook()
    expect(shown.get('data-theme')).toBe('light')
  })

  it('has the variant and the colours of last time, and only attributes it knows', () => {
    const data = { 'data-variant': 'warm', onclick: 'x', 'data-theme': 'dark' }
    const light = { data, style: '--accent: red', bg: '#fbf9f5' }
    kept.set('atrium.prefs', '{"theme":"light"}')
    kept.set('atrium.web.look', JSON.stringify({ light }))
    showLook()
    expect(shown.get('data-variant')).toBe('warm')
    expect(shown.get('data-theme')).toBe('light')
    expect(shown.has('onclick')).toBe(false)
    expect(style.cssText).toBe('--accent: red')
    expect(shown.get('theme-color')).toBe('#fbf9f5')
  })

  it('takes the start screen in the colour of the page, or else of light or dark', () => {
    showLook()
    expect(shown.get('manifest')).toBe('/assets/atrium-1a2b3c4d-0f1115.webmanifest')
    const dark = { data: {}, style: '', bg: '#000' }
    kept.set('atrium.web.look', JSON.stringify({ dark }))
    showLook()
    expect(shown.get('manifest')).toBe('/assets/atrium-1a2b3c4d-000000.webmanifest')
    kept.set('atrium.web.look', JSON.stringify({ dark: { ...dark, bg: '#123456' } }))
    showLook()
    expect(shown.get('manifest')).toBe('/assets/atrium-1a2b3c4d-0f1115.webmanifest')
  })

  it('reads the settings of a sign-in that ends with the tab, and survives damage', () => {
    tab.set(STASH, JSON.stringify({ 'atrium.prefs': '{"theme":"light"}' }))
    showLook()
    expect(shown.get('data-theme')).toBe('light')
    tab.set(STASH, '{')
    kept.set('atrium.web.look', 'no')
    expect(showLook).not.toThrow()
  })
})
