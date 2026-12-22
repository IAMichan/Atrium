import { getClient } from '@/api/session'
import { downloadBlob } from '@/lib/files'
import { useStore } from '@/store'
import { errorMessage } from '../dialogs/kit'

/** The pictures that a browser shows by itself. */
export const PREVIEW = /^image\/(png|jpeg|gif|webp|bmp|avif)$/
/** Larger pictures only load when someone asks for them. */
export const MAX_PREVIEW = 4 * 1024 * 1024

interface File {
  part: string
  name: string
  type: string
}

export async function saveMailFile(message: string, f: File): Promise<void> {
  try {
    downloadBlob(await getClient().mail.file(message, f.part), f.name || 'file')
  } catch (error) {
    useStore.getState().showToast(errorMessage(error, 'Could not get this file'), { tone: 'error' })
  }
}

/** Shows a picture; anything else is downloaded. */
export function openMailFile(message: string, f: File): Promise<void> {
  if (!PREVIEW.test(f.type)) return saveMailFile(message, f)
  useStore.getState().openDialog({
    type: 'mail-picture',
    url: getClient().mail.fileUrl(message, f.part),
    name: f.name || 'Picture',
    save: () => void saveMailFile(message, f),
  })
  return Promise.resolve()
}
