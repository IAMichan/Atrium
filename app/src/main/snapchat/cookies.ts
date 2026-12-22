import type { Cookie, CookiesSetDetails, Session } from 'electron'

const KEEP_SECONDS = 30 * 24 * 60 * 60

/**
 * What to store so that a cookie of Snapchat survives a restart, or null when it does by itself or
 * belongs to someone else. A browser that goes on where you left off keeps these cookies too.
 */
export function lastingCookie(cookie: Cookie, now: number): CookiesSetDetails | null {
  const host = (cookie.domain ?? '').replace(/^\./, '')
  if (!cookie.session || !(host === 'snapchat.com' || host.endsWith('.snapchat.com'))) return null
  return {
    url: `https://${host}${cookie.path ?? '/'}`,
    name: cookie.name,
    value: cookie.value,
    // A cookie for one host only must stay that way: a name with __Host- demands it.
    ...(cookie.hostOnly ? {} : { domain: cookie.domain }),
    path: cookie.path,
    secure: cookie.secure,
    httpOnly: cookie.httpOnly,
    sameSite: cookie.sameSite,
    expirationDate: now / 1000 + KEEP_SECONDS,
  }
}

export function keepSignedIn(ses: Session): void {
  ses.cookies.removeAllListeners('changed')
  ses.cookies.on('changed', (_event, cookie, _cause, removed) => {
    const details = removed ? null : lastingCookie(cookie, Date.now())
    if (details) void ses.cookies.set(details).catch(() => undefined)
  })
}
