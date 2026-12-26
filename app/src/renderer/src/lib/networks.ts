import type { Network, NetworkID } from '@/api/types'

export interface NetworkInfo {
  id: NetworkID
  name: string
  letter: string
  color: string
}

/** The same as in the core, which lib/core.test.ts checks. */
const FALLBACKS: Record<string, NetworkInfo> = {
  whatsapp: { id: 'whatsapp', name: 'WhatsApp', letter: 'W', color: '#1FA855' },
  signal: { id: 'signal', name: 'Signal', letter: 'S', color: '#3A76F0' },
  telegram: { id: 'telegram', name: 'Telegram', letter: 'T', color: '#2AA3DF' },
  instagram: { id: 'instagram', name: 'Instagram', letter: 'I', color: '#D6336C' },
  linkedin: { id: 'linkedin', name: 'LinkedIn', letter: 'L', color: '#0A66C2' },
  slack: { id: 'slack', name: 'Slack', letter: 'K', color: '#7C3AED' },
  teams: { id: 'teams', name: 'Microsoft Teams', letter: 'E', color: '#6264A7' },
  discord: { id: 'discord', name: 'Discord', letter: 'D', color: '#5865F2' },
  messenger: { id: 'messenger', name: 'Messenger', letter: 'M', color: '#0084FF' },
  gmessages: { id: 'gmessages', name: 'Google Messages', letter: 'G', color: '#1A73E8' },
  twitter: { id: 'twitter', name: 'X', letter: 'X', color: '#111111' },
  snapchat: { id: 'snapchat', name: 'Snapchat', letter: 'C', color: '#FFFC00' },
  t3code: { id: 't3code', name: 'T3 Code', letter: '3', color: '#18181B' },
  bluesky: { id: 'bluesky', name: 'Bluesky', letter: 'B', color: '#1185FE' },
}

const UNKNOWN_COLOR = '#6B7280'

/** Network metadata from the core, falling back to built-in defaults for unknown ids. */
export function networkInfo(networks: Record<string, Network>, id: NetworkID): NetworkInfo {
  const known = networks[id]
  if (known) return { id, name: known.name, letter: known.letter, color: known.color }
  return (
    FALLBACKS[id] ?? {
      id,
      name: id.charAt(0).toUpperCase() + id.slice(1),
      letter: (id.charAt(0) || '?').toUpperCase(),
      color: UNKNOWN_COLOR,
    }
  )
}

/** "WhatsApp", "WhatsApp and Instagram", "WhatsApp, Signal and Telegram". */
export function joinNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? ''
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
}
