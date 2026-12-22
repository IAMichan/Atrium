/**
 * The sync server that is used unless the person names another one. Infaris runs it.
 * Empty is allowed, for a build that ships without one: then the address is asked for first.
 */
export const DEFAULT_SYNC_SERVER = 'https://atrium-sync.infaris.app'

/** Said wherever the address is asked for. */
export const SERVER_EXPLANATION =
  'Use the address of a server that you, or someone you trust, runs. No server can read your data.'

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
