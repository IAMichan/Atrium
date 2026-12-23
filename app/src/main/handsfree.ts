import { app, globalShortcut, powerSaveBlocker, type WebContents } from 'electron'
import { IPC } from '../shared/ipc'

/** Talks to Atrium from any app, only while hands-free is on. */
const TALK = 'CommandOrControl+Shift+Space'

let on: { contents: WebContents; blocker: number; off: () => void } | null = null

/**
 * Hands-free has to hear and speak while Atrium is behind another window: no slowed down timers,
 * no computer that falls asleep, and a key that works everywhere. Gives false when another app has
 * that key.
 */
export function setHandsfree(contents: WebContents, active: boolean): boolean {
  if (!active) {
    if (on?.contents === contents) stop()
    return true
  }
  if (on?.contents !== contents) {
    stop()
    contents.setBackgroundThrottling(false)
    // A window that reloads or closes does not say goodbye.
    const off = (): void => {
      if (on?.contents === contents) stop()
    }
    contents.once('did-start-loading', off)
    contents.once('destroyed', off)
    on = { contents, off, blocker: powerSaveBlocker.start('prevent-app-suspension') }
  }
  if (globalShortcut.isRegistered(TALK)) return true
  return globalShortcut.register(TALK, () => on?.contents.send(IPC.talk))
}

function stop(): void {
  if (!on) return
  const { contents, blocker, off } = on
  on = null
  powerSaveBlocker.stop(blocker)
  if (app.isReady()) globalShortcut.unregister(TALK)
  if (contents.isDestroyed()) return
  contents.removeListener('did-start-loading', off)
  contents.removeListener('destroyed', off)
  contents.setBackgroundThrottling(true)
}
