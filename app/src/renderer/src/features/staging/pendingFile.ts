import type { Chat } from '@/api/types'
import { NO_EDITS, type History } from './edits'

/** A file that waits in the message field until it is sent. */
export interface PendingFile {
  id: number
  file: File
  /** A photo or video to show, as a blob address. */
  preview: string | null
  /** The size of a photo, read while it waits, so the message has its shape at once. */
  size?: { width: number; height: number }
  caption: string
  /** The other person can open it once. */
  once: boolean
  /** A photo goes out in its own size; without this it is made smaller first. */
  hd: boolean
  edits: History
}

let lastId = 0

export function pendingFile(file: File): PendingFile {
  return {
    id: ++lastId,
    file,
    preview: /^(image|video)\//.test(file.type) ? URL.createObjectURL(file) : null,
    caption: '',
    once: false,
    hd: true,
    edits: NO_EDITS,
  }
}

/** Whether a chat takes this file as view once. */
export const takesOnce = (chat: Chat, file: File): boolean =>
  !!chat.capabilities.view_once?.includes(file.type.split('/')[0] ?? '')

export function release(files: PendingFile[]): void {
  for (const { preview } of files) if (preview) URL.revokeObjectURL(preview)
}
