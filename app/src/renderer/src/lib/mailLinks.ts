import { isWebVersion } from './web'

/** A browser opens Atrium with the link behind this. It stays in the browser: no server sees it. */
const HASH = /^#mailto=(.+)$/

/** Whether this browser can let a web page open mail links. Safari and phones cannot. */
export const canTakeMailLinks = (): boolean =>
  isWebVersion && typeof navigator !== 'undefined' && 'registerProtocolHandler' in navigator

/** The browser asks the person, and does not tell the page what they chose. */
export const askForMailLinks = (): void =>
  navigator.registerProtocolHandler('mailto', `${location.origin}/#mailto=%s`)

/** The mail link that this address was opened with. */
export function mailLinkIn(hash: string): string | null {
  const link = HASH.exec(hash)?.[1]
  if (!link) return null
  try {
    return decodeURIComponent(link)
  } catch {
    return null
  }
}

/** Hands over the mail link that opened this page, and those that come later. */
export function followMailLinks(open: (url: string) => void): () => void {
  if (!isWebVersion) return () => undefined
  const take = (): void => {
    if (!HASH.test(location.hash)) return
    const link = mailLinkIn(location.hash)
    history.replaceState(history.state, '', location.pathname)
    if (link) open(link)
  }
  take()
  window.addEventListener('hashchange', take)
  return () => window.removeEventListener('hashchange', take)
}
