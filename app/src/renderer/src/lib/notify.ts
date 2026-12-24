import type { NotifyPayload } from '@shared/ipc'
import { isLocked } from './appLock'

/**
 * A notification of the computer. While Atrium is locked it does not say who or what it is about:
 * the notification is on the screen that the lock is there for.
 */
export function notify(payload: NotifyPayload, whenLocked = 'Unlock to see what is new'): void {
  window.atrium?.notify(
    isLocked() ? { title: 'Atrium', body: whenLocked, chatId: payload.chatId } : payload,
  )
}
