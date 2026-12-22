/**
 * The sync server address that is filled in by default. Empty on purpose: Atrium
 * does not come with a server, so the person (or whoever ships this build) names one.
 */
export const DEFAULT_SYNC_SERVER = ''

/** Said wherever the address is asked for. */
export const SERVER_EXPLANATION =
  'Atrium has no sync server of its own. Use the address of one that you, or someone you trust, runs.'

/** The part of an address that people recognise. */
export function serverName(address: string): string {
  try {
    return new URL(address).host
  } catch {
    return address
  }
}

/** A short, generic name for this kind of computer. The sync server sees it; keep it free of names. */
export function platformLabel(): string {
  const p = navigator.platform.toLowerCase()
  if (p.includes('win')) return 'Windows computer'
  if (p.includes('mac')) return 'Mac'
  if (p.includes('linux')) return 'Linux computer'
  return 'Computer'
}
