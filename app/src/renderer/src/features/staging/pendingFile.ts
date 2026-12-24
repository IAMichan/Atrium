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
  edits: History
}

let lastId = 0

export function pendingFile(file: File): PendingFile {
  return {
    id: ++lastId,
    file,
    preview: /^(image|video)\//.test(file.type) ? URL.createObjectURL(file) : null,
    caption: '',
    edits: NO_EDITS,
  }
}

export function release(files: PendingFile[]): void {
  for (const { preview } of files) if (preview) URL.revokeObjectURL(preview)
}
