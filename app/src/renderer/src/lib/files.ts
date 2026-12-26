import { stripBidi } from '@shared/bidi'

/** Offers a file made in the app as a download. */
export function downloadBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

/** A title that is safe as a file name on every system. */
export function fileName(title: string, extension: string): string {
  const clean = stripBidi(title)
    .replace(/[<>:"/\\|?*\p{Cc}]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  // Cut by characters, so an emoji is never split in half.
  return `${Array.from(clean).slice(0, 80).join('') || 'chat'}.${extension}`
}

export function imageSize(file: File): Promise<{ width: number; height: number } | null> {
  if (!file.type.startsWith('image/') || typeof createImageBitmap !== 'function') {
    return Promise.resolve(null)
  }
  return createImageBitmap(file).then(
    (bitmap) => {
      const size = { width: bitmap.width, height: bitmap.height }
      bitmap.close()
      return size
    },
    () => null,
  )
}

/** A name from a message, safe to show: no bidirectional controls that could reorder it. */
export function displayName(name: string): string {
  return stripBidi(name)
}

/** The same list as in shared/office/page.ts. */
const READABLE =
  /\.(docx|docm|dotx|xlsx|xlsm|csv|tsv|txt|md|log|json|xml|ya?ml|ini|sql|js|ts|tsx|css|py|go|sh|ps1|srt|vtt)$/i

/** The name to open a file with in the reader window of Atrium, or null when it cannot show it. */
export function readerName(shown: string, name: string, type: string): string | null {
  if (/\.pdf$/i.test(name)) return name
  if (type === 'application/pdf') return `${shown}.pdf`
  return READABLE.test(name) ? name : null
}
