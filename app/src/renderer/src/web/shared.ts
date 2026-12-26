import { openShared, whenLoaded } from '@/lib/sharedIn'
import { useStore } from '@/store'

// What a person shares to Atrium in the browser. Installed on Android or with Edge on Windows it is
// in the share menu (share_target in vite.browser.config.mts): sw.js keeps what came in until the
// page takes it here. An iPhone has no such thing for web apps, so there a shortcut copies it and
// opens the page with #paste.

/** sw.js knows this name too. */
const SHARED = 'atrium-shared'
/** Older than this the person has given up on it. */
const KEEP_MS = 60 * 60_000
export const PASTE = '#paste'

const isOld = (response: Response): boolean =>
  Date.now() - Number(response.headers.get('X-At')) > KEEP_MS

/** Without a sign-in nothing takes it out, so what is too old goes whenever the page is open. */
export function forgetOldShared(): () => void {
  const look = async (): Promise<void> => {
    if (!('caches' in window) || !(await caches.has(SHARED))) return
    const cache = await caches.open(SHARED)
    for (const request of await cache.keys()) {
      const response = await cache.match(request)
      if (response && isOld(response)) await cache.delete(request)
    }
  }
  const run = (): void => void look().catch(() => undefined)
  run()
  const timer = setInterval(run, 60_000)
  return () => clearInterval(timer)
}

/** Takes it out, so it comes only once and does not stay in the browser. */
async function take(): Promise<void> {
  if (!('caches' in window) || !(await caches.has(SHARED))) return
  const cache = await caches.open(SHARED)
  const files: File[] = []
  let text = ''
  for (const request of await cache.keys()) {
    const response = await cache.match(request)
    if (!response) continue
    const { headers } = response
    if (isOld(response)) continue
    const name = headers.get('X-Name')
    if (name === null) text = await response.text()
    else {
      const type = headers.get('Content-Type') ?? ''
      files.push(new File([await response.blob()], decodeURIComponent(name) || 'file', { type }))
    }
  }
  await caches.delete(SHARED)
  openShared({ files, text })
}

function paste(): void {
  if (location.hash !== PASTE) return
  history.replaceState(history.state, '', location.pathname)
  whenLoaded(() => useStore.getState().openDialog({ type: 'mail-paste' }))
}

export function followShared(): () => void {
  take().catch(() => undefined)
  paste()
  window.addEventListener('hashchange', paste)
  return () => window.removeEventListener('hashchange', paste)
}

/** For who signs out before choosing a chat. */
export const forgetShared = (): Promise<unknown> =>
  'caches' in window ? caches.delete(SHARED).catch(() => false) : Promise.resolve()

/** What is on the clipboard. Has to follow a click: the browser asks the person. */
export async function readClipboard(): Promise<{ files: File[]; text: string }> {
  const files: File[] = []
  let text = ''
  for (const item of await navigator.clipboard.read()) {
    const type = item.types.find((t) => /^(image|video|audio|application)\//.test(t))
    if (type) {
      const ending = type.split('/')[1]?.replace('jpeg', 'jpg') ?? 'bin'
      files.push(new File([await item.getType(type)], `shared.${ending}`, { type }))
    } else if (item.types.includes('text/plain'))
      text = await (await item.getType('text/plain')).text()
  }
  return { files, text }
}
