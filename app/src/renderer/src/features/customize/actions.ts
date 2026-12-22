import type { ThemeMode } from '@shared/ipc'
import { ACCENTS, accentHex, INFARIS_ACCENT } from '@/lib/palette'
import { defaultPrefs, savePrefs, type Prefs } from '@/lib/prefs'
import { useStore } from '@/store'
import { LOOK_KEYS } from './lookCode'

/** One tile in the theme picker. */
export type ThemeChoice =
  'system' | 'light' | 'warm' | 'dark' | 'dim' | 'black' | 'infaris' | 'infaris-light'

export const THEME_CHOICES: { id: ThemeChoice; label: string }[] = [
  { id: 'system', label: 'System' },
  { id: 'light', label: 'Light' },
  { id: 'warm', label: 'Warm' },
  { id: 'dark', label: 'Dark' },
  { id: 'dim', label: 'Dim' },
  { id: 'black', label: 'Black' },
  { id: 'infaris', label: 'Infaris' },
  { id: 'infaris-light', label: 'Infaris light' },
]

/** Changes several settings at once, in one store update (so the look changes in one frame). */
export function updatePrefs(patch: Partial<Prefs>): void {
  const prefs = { ...useStore.getState().prefs, ...patch }
  useStore.setState({ prefs })
  savePrefs(prefs)
}

export function currentChoice(prefs: Prefs): ThemeChoice {
  if (prefs.theme === 'system') return 'system'
  if (prefs.theme === 'light') {
    if (prefs.lightVariant === 'infaris') return 'infaris-light'
    return prefs.lightVariant === 'warm' ? 'warm' : 'light'
  }
  return prefs.darkVariant === 'default' ? 'dark' : prefs.darkVariant
}

/** Infaris is a whole look: both schemes, the red accent and straight corners. */
const infaris = (theme: ThemeMode): Partial<Prefs> => ({
  theme,
  lightVariant: 'infaris',
  darkVariant: 'infaris',
  accent: INFARIS_ACCENT,
  corners: 'square',
})

const PATCHES: Record<ThemeChoice, Partial<Prefs>> = {
  system: { theme: 'system' },
  light: { theme: 'light', lightVariant: 'default' },
  warm: { theme: 'light', lightVariant: 'warm' },
  dark: { theme: 'dark', darkVariant: 'default' },
  dim: { theme: 'dark', darkVariant: 'dim' },
  black: { theme: 'dark', darkVariant: 'black' },
  infaris: infaris('dark'),
  'infaris-light': infaris('light'),
}

export function chooseTheme(choice: ThemeChoice): void {
  const { prefs } = useStore.getState()
  let patch = PATCHES[choice]
  const leaves =
    choice !== 'system' &&
    !choice.startsWith('infaris') &&
    (prefs.lightVariant === 'infaris' || prefs.darkVariant === 'infaris')
  if (leaves) {
    // What came with the look goes with it, unless it was changed in the meantime.
    patch = {
      lightVariant: 'default',
      darkVariant: 'default',
      ...(prefs.accent === INFARIS_ACCENT && { accent: defaultPrefs.accent }),
      ...(prefs.corners === 'square' && { corners: defaultPrefs.corners }),
      ...patch,
    }
  }
  updatePrefs(patch)
  window.atrium?.setTheme(patch.theme as ThemeMode)
}

export function chooseAccent(accent: string): void {
  if (accentHex(accent)) updatePrefs({ accent })
}

/** Only the settings a look code carries. */
export function lookOfPrefs(prefs: Prefs): Partial<Prefs> {
  const out: Record<string, unknown> = {}
  for (const key of LOOK_KEYS) out[key] = prefs[key]
  return out as Partial<Prefs>
}

export function resetLook(): void {
  const before = lookOfPrefs(useStore.getState().prefs)
  updatePrefs(lookOfPrefs(defaultPrefs))
  window.atrium?.setTheme(defaultPrefs.theme)
  useStore.getState().showToast('Appearance is back to the default.', {
    undo: () => {
      updatePrefs(before)
      window.atrium?.setTheme((before.theme ?? defaultPrefs.theme) as ThemeMode)
    },
  })
}

export const ACCENT_LABEL = (accent: string): string =>
  ACCENTS.find((a) => a.id === accent)?.label ?? 'Custom'
