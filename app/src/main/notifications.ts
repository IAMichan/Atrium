import { createHash } from 'node:crypto'
import { nativeImage, Notification } from 'electron'
import type { NotifyPayload } from '../shared/ipc'
import { truncate } from './util/text'

const MAX_ICON = 1_000_000
const PNG = 'data:image/png;base64,'
/** How many stay clickable. Without a reference here a click does nothing once memory is cleaned. */
const KEPT = 100

const isText = (value: unknown, max: number): value is string =>
  typeof value === 'string' && value.length <= max

export function parseNotification(raw: unknown): NotifyPayload | null {
  const p = raw as Record<keyof NotifyPayload, unknown> | null
  if (!p || !isText(p.title, 2000) || !isText(p.body, 5000) || !isText(p.chatId, 500)) return null
  return {
    title: truncate(p.title, 120),
    body: truncate(p.body, 600),
    chatId: p.chatId,
    tag: isText(p.tag, 500) && p.tag ? p.tag : p.chatId,
    icon: isText(p.icon, MAX_ICON) && p.icon.startsWith(PNG) ? p.icon : undefined,
  }
}

/** The notifications of the computer: at most one for each chat. */
export class Notifications {
  private readonly shown = new Map<string, Notification>()
  private count = 0

  show(p: NotifyPayload, onClick: () => void): void {
    const tag = p.tag || `other:${(this.count += 1)}`
    // Windows and macOS put it in the place of the one with this id. Windows takes 64 characters.
    const id = createHash('sha256').update(tag).digest('hex').slice(0, 32)
    if (process.platform === 'linux') this.shown.get(tag)?.close()
    const notification = new Notification({
      id,
      title: p.title,
      body: p.body,
      icon: p.icon ? nativeImage.createFromDataURL(p.icon) : undefined,
      // The renderer plays its own sound.
      silent: true,
    })
    notification.on('click', () => {
      if (this.shown.get(tag) === notification) this.shown.delete(tag)
      onClick()
    })
    this.shown.delete(tag)
    this.shown.set(tag, notification)
    const [oldest] = this.shown.keys()
    if (this.shown.size > KEPT && oldest !== undefined) this.shown.delete(oldest)
    notification.show()
  }

  clear(tag: string): void {
    this.shown.get(tag)?.close()
    this.shown.delete(tag)
  }
}
