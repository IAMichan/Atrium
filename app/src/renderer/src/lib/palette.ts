/**
 * The surface colours of every look. tokens.css has the same values (theme.test.ts keeps them in
 * step) so the first paint is right before any script runs; the accent maths here needs them.
 */
export type Scheme = 'light' | 'dark'
export type Variant = 'default' | 'warm' | 'dim' | 'black' | 'infaris'

export interface Palette {
  scheme: Scheme
  variant: Variant
  /** CSS variable (without the dashes) to value. */
  tokens: Record<string, string>
}

const light = {
  bg: '#ffffff',
  rail: '#f7f7f9',
  'rail-active': '#ffffff',
  border: '#ececf0',
  'border-strong': '#d5d7de',
  text: '#15171c',
  soft: '#474d5a',
  muted: '#626877',
  field: '#f1f2f5',
  hover: '#f4f4f7',
  bubble: '#f1f2f5',
  danger: '#c62828',
  'danger-soft': '#fdf1f1',
  ok: '#1a9d52',
  warn: '#b45309',
}

const dark = {
  bg: '#0f1115',
  rail: '#14161b',
  'rail-active': '#1f232b',
  border: '#23262e',
  'border-strong': '#353a46',
  text: '#e8eaee',
  soft: '#b4bac6',
  muted: '#949bab',
  field: '#1a1d24',
  hover: '#191c22',
  bubble: '#1f232b',
  danger: '#f87171',
  'danger-soft': '#2b1719',
  ok: '#3ecf7a',
  warn: '#f5b83d',
}

export const PALETTES: Record<string, Palette> = {
  light: { scheme: 'light', variant: 'default', tokens: light },
  warm: {
    scheme: 'light',
    variant: 'warm',
    tokens: {
      ...light,
      bg: '#fbf9f5',
      rail: '#f3efe8',
      'rail-active': '#fffdf9',
      border: '#e8e2d7',
      'border-strong': '#d1c9ba',
      text: '#1f1b16',
      soft: '#514b43',
      muted: '#675f54',
      field: '#efe9de',
      hover: '#f1ece3',
      bubble: '#eee8dd',
      danger: '#b92b2b',
      'danger-soft': '#fbeeea',
    },
  },
  dark: { scheme: 'dark', variant: 'default', tokens: dark },
  dim: {
    scheme: 'dark',
    variant: 'dim',
    tokens: {
      ...dark,
      bg: '#1c2028',
      rail: '#21252e',
      'rail-active': '#2a2f3a',
      border: '#2c313c',
      'border-strong': '#3f4552',
      text: '#e6e9ef',
      soft: '#b8bfcc',
      muted: '#9aa2b2',
      field: '#262b35',
      hover: '#252a33',
      bubble: '#2a2f3a',
      danger: '#ff8080',
      'danger-soft': '#3a2226',
    },
  },
  black: {
    scheme: 'dark',
    variant: 'black',
    tokens: {
      ...dark,
      bg: '#000000',
      rail: '#0a0a0c',
      'rail-active': '#16171a',
      border: '#1c1d21',
      'border-strong': '#2e3036',
      text: '#ececf0',
      soft: '#b5b8c1',
      muted: '#9a9ea8',
      field: '#121316',
      hover: '#101114',
      bubble: '#17181c',
      danger: '#ff7b7b',
      'danger-soft': '#240f11',
    },
  },
  // Warm graphite and paper of the Infaris house style, for its red accent.
  infaris: {
    scheme: 'dark',
    variant: 'infaris',
    tokens: {
      ...dark,
      bg: '#0b0a08',
      rail: '#191714',
      'rail-active': '#282623',
      border: '#2a2825',
      'border-strong': '#45413d',
      text: '#fbfaf8',
      soft: '#c9c5bf',
      muted: '#a4a09c',
      field: '#211f1c',
      hover: '#211f1c',
      bubble: '#211f1c',
      danger: '#ff7172',
      'danger-soft': '#2c1513',
      ok: '#00d492',
      warn: '#ffb900',
    },
  },
  'infaris-light': {
    scheme: 'light',
    variant: 'infaris',
    tokens: {
      ...light,
      bg: '#fefdfb',
      rail: '#fcf9f7',
      'rail-active': '#fffffe',
      border: '#e7e5e2',
      'border-strong': '#cfccc6',
      text: '#0c0a08',
      soft: '#4a4743',
      muted: '#68645f',
      field: '#f2efec',
      hover: '#f6f4f2',
      bubble: '#f6f4f2',
      danger: '#c41d1f',
      'danger-soft': '#fdf1f0',
      ok: '#008154',
      warn: '#b65200',
    },
  },
}

/** The accent and corners that belong to the Infaris look. */
export const INFARIS_ACCENT = '#e5382b'

export type PaletteId = 'light' | 'warm' | 'dark' | 'dim' | 'black' | 'infaris' | 'infaris-light'

/** The palette for a resolved scheme and the variant the user chose for it. */
export function paletteFor(scheme: Scheme, variant: Variant): Palette {
  const id =
    scheme === 'light'
      ? ({ warm: 'warm', infaris: 'infaris-light' } as Partial<Record<Variant, PaletteId>>)[variant]
      : ({ dim: 'dim', black: 'black', infaris: 'infaris' } as Partial<Record<Variant, PaletteId>>)[
          variant
        ]
  return PALETTES[id ?? scheme] as Palette
}

export interface AccentPreset {
  id: string
  label: string
  hex: string
}

export const ACCENTS: readonly AccentPreset[] = [
  { id: 'teal', label: 'Teal', hex: '#0d9488' },
  { id: 'blue', label: 'Blue', hex: '#2563eb' },
  { id: 'green', label: 'Green', hex: '#16a34a' },
  { id: 'amber', label: 'Amber', hex: '#f59e0b' },
  { id: 'orange', label: 'Orange', hex: '#ea580c' },
  { id: 'rose', label: 'Rose', hex: '#e11d48' },
  { id: 'indigo', label: 'Indigo', hex: '#4f46e5' },
  { id: 'graphite', label: 'Graphite', hex: '#4b5563' },
]

export const DEFAULT_ACCENT = 'teal'
export const DEFAULT_ACCENT_HEX = '#0d9488'

/** A preset id or a "#rrggbb" colour; anything else is not an accent. */
export function accentHex(accent: string): string | null {
  const preset = ACCENTS.find((a) => a.id === accent)
  if (preset) return preset.hex
  return /^#[0-9a-f]{6}$/i.test(accent) ? accent.toLowerCase() : null
}
