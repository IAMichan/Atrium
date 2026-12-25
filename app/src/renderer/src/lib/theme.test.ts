import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { deriveAccent } from './accent'
import { avatarPalette, contrast, fromOklch, parseHex, toHex, toOklch } from './colors'
import {
  ACCENTS,
  DEFAULT_ACCENT_HEX,
  PALETTES,
  accentHex,
  paletteFor,
  type Palette,
} from './palette'

const AA = 4.5
const SURFACES = ['bg', 'rail', 'field', 'hover', 'bubble', 'rail-active'] as const
const palettes = Object.entries(PALETTES)

/** Presets plus colours that are hard: very light, very dark, neon, grey, near white. */
const FREE = [
  '#ffffff',
  '#000000',
  '#ffeb3b',
  '#00ff00',
  '#ff0000',
  '#0000ff',
  '#808080',
  '#fefefe',
  '#123456',
  '#ff00ff',
  '#00ffff',
  '#7f7f00',
  '#f5f5dc',
]
const ACCENT_SET = [...ACCENTS.map((a) => a.hex), ...FREE]

const t = (p: Palette, name: string): string => p.tokens[name] ?? '#ff00ff'

describe('colour maths', () => {
  it('round-trips hex through OKLCH', () => {
    for (const hex of ['#4f46e5', '#16a34a', '#808080', '#ffffff', '#000000']) {
      expect(toHex(parseHex(fromOklch(toOklch(hex))) ?? [0, 0, 0])).toBe(hex)
    }
  })

  it('knows the extremes of contrast', () => {
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 0)
    expect(contrast('#777777', '#777777')).toBe(1)
  })

  it('accepts only real accents', () => {
    expect(accentHex('indigo')).toBe('#4f46e5')
    expect(accentHex('#ABCDEF')).toBe('#abcdef')
    for (const bad of ['', 'red', '#12', '#12345', 'url(x)', '#gggggg', 'expression(1)'])
      expect(accentHex(bad)).toBeNull()
  })
})

describe.each(palettes)('palette %s', (_name, palette) => {
  it.each(SURFACES)('text, soft and muted read on %s', (surface) => {
    for (const ink of ['text', 'soft', 'muted']) {
      expect(
        contrast(t(palette, ink), t(palette, surface)),
        `${ink} on ${surface}`,
      ).toBeGreaterThanOrEqual(AA)
    }
  })

  it('shows danger text on its backgrounds', () => {
    for (const surface of ['bg', 'field', 'danger-soft']) {
      expect(contrast(t(palette, 'danger'), t(palette, surface)), surface).toBeGreaterThanOrEqual(
        AA,
      )
    }
  })

  it('keeps status colours visible as dots', () => {
    for (const colour of ['ok', 'warn']) {
      expect(contrast(t(palette, colour), t(palette, 'bg')), colour).toBeGreaterThanOrEqual(3)
    }
  })

  it('reads warnings on every background', () => {
    for (const surface of SURFACES) {
      expect(contrast(t(palette, 'warn'), t(palette, surface)), surface).toBeGreaterThanOrEqual(AA)
    }
  })

  it('draws borders that can be seen', () => {
    expect(contrast(t(palette, 'border-strong'), t(palette, 'bg'))).toBeGreaterThanOrEqual(1.3)
  })

  it('has the same scheme as its tokens say', () => {
    const dark = contrast(t(palette, 'bg'), '#000000') < contrast(t(palette, 'bg'), '#ffffff')
    expect(dark).toBe(palette.scheme === 'dark')
  })

  it.each(ACCENT_SET)('accent %s stays readable', (hex) => {
    const a = deriveAccent(hex, palette)
    expect(contrast(a.onAccent, a.accent), 'on accent').toBeGreaterThanOrEqual(AA)
    expect(contrast(a.onAccent, a.hover), 'on hover').toBeGreaterThanOrEqual(AA)
    expect(contrast(a.onAccentSoft, a.accent), 'secondary on accent').toBeGreaterThanOrEqual(AA)
    for (const surface of [...SURFACES.map((s) => t(palette, s)), a.soft]) {
      expect(contrast(a.link, surface), `link on ${surface}`).toBeGreaterThanOrEqual(AA)
    }
    for (const ink of ['text', 'soft', 'muted']) {
      expect(contrast(t(palette, ink), a.soft), `${ink} on soft`).toBeGreaterThanOrEqual(AA)
    }
    expect(contrast(a.accent, t(palette, 'bg')), 'fill against page').toBeGreaterThanOrEqual(1.8)
  })
})

describe('avatars', () => {
  it.each(avatarPalette())('white initials read on %s', (colour) => {
    expect(contrast('#ffffff', colour)).toBeGreaterThanOrEqual(AA)
  })
})

describe('tokens.css', () => {
  const css = readFileSync(new URL('../styles/tokens.css', import.meta.url), 'utf8')

  function block(selector: string): Record<string, string> {
    const at = css.indexOf(`\n${selector} {`)
    expect(at, `${selector} is missing`).toBeGreaterThanOrEqual(0)
    const body = css.slice(css.indexOf('{', at) + 1, css.indexOf('}', at))
    const out: Record<string, string> = {}
    for (const m of body.matchAll(/--([a-z-]+):\s*([^;]+);/g)) out[m[1] ?? ''] = (m[2] ?? '').trim()
    return out
  }

  const selectors: Record<string, string> = {
    light: ':root',
    warm: ":root[data-theme='light'][data-variant='warm']",
    dark: ":root[data-theme='dark']",
    dim: ":root[data-theme='dark'][data-variant='dim']",
    black: ":root[data-theme='dark'][data-variant='black']",
    infaris: ":root[data-theme='dark'][data-variant='infaris']",
    'infaris-light': ":root[data-theme='light'][data-variant='infaris']",
    zinc: ":root[data-theme='dark'][data-variant='zinc']",
    'zinc-light': ":root[data-theme='light'][data-variant='zinc']",
  }

  it.each(Object.entries(selectors))('%s matches lib/palette.ts', (id, selector) => {
    const palette = PALETTES[id] as Palette
    const found = block(selector)
    const base = ['warm', 'infaris-light', 'zinc-light'].includes(id)
      ? block(selectors.light as string)
      : {}
    const dbase = ['dim', 'black', 'infaris', 'zinc'].includes(id)
      ? block(selectors.dark as string)
      : {}
    for (const [name, value] of Object.entries(palette.tokens)) {
      expect(found[name] ?? dbase[name] ?? base[name], `--${name}`).toBe(value)
    }
  })

  it.each(['light', 'dark'])('static accent of %s is the derived default', (id) => {
    const a = deriveAccent(DEFAULT_ACCENT_HEX, paletteFor(id as 'light' | 'dark', 'default'))
    const found = block(selectors[id] as string)
    expect(found.accent).toBe(a.accent)
    expect(found['accent-hover']).toBe(a.hover)
    expect(found['accent-soft']).toBe(a.soft)
    expect(found['on-accent']).toBe(a.onAccent)
    expect(found['on-accent-soft']).toBe(a.onAccentSoft)
    expect(found.link).toBe(a.link)
  })
})
