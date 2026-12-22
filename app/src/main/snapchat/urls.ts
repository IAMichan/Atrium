export const WEB_URL = 'https://www.snapchat.com/web/'
export const SIGN_IN_URL = `https://accounts.snapchat.com/accounts/v2/login?continue=${encodeURIComponent('https://www.snapchat.com/web')}`

export type Place =
  /** The web client, which only stays open for someone who is signed in. */
  | 'web'
  /** Where the web client sends someone who is not signed in. */
  | 'home'
  | 'other'

export function placeOf(url: string): Place {
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return 'other'
  }
  if (parsed.protocol !== 'https:') return 'other'
  if (parsed.hostname === 'web.snapchat.com') return 'web'
  if (parsed.hostname !== 'www.snapchat.com') return 'other'
  if (/^\/web(\/|$)/.test(parsed.pathname)) return 'web'
  return parsed.pathname === '/' ? 'home' : 'other'
}

/** Session keys come from the core and end up in the name of a folder. */
export const validSession = (key: string): boolean => /^[0-9a-f]{32}$/.test(key)
