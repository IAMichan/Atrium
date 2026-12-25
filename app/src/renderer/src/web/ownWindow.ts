import { useStore } from '@/store'

/**
 * A chat in a window of its own, as in the desktop app. It is this page again with `?chat=`, with a
 * connection of its own. The browser gives it the session of the tab that opened it.
 */

const CHANNEL = 'atrium-own-window'
const open = new Map<string, Window>()

const channel = (): BroadcastChannel | null =>
  typeof BroadcastChannel === 'function' ? new BroadcastChannel(CHANNEL) : null

/** One window per conversation; asking again brings it forward. Has to follow a click or key. */
export function openChatWindow(key: string): void {
  const there = open.get(key)
  if (there && !there.closed) return there.focus()
  const url = `/?chat=${encodeURIComponent(key)}`
  const own = window.open(url, `atrium-${key}`, 'popup,width=520,height=720')
  if (own) return void open.set(key, own)
  useStore
    .getState()
    .showToast('Your browser blocked the window. Allow pop-ups for Atrium and try again.', {
      tone: 'error',
    })
}

/** Signing out ends the windows with one chat too: each of them has the session. */
export function closeChatWindows(): void {
  const to = channel()
  to?.postMessage('close')
  to?.close()
}

/** In a window with one chat. */
export function followMainWindow(): () => void {
  const from = channel()
  if (from) from.onmessage = () => window.close()
  return () => from?.close()
}
