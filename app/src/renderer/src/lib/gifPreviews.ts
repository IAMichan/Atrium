import type { Gif } from '@shared/ipc'
import { localDb } from './localDb'

/** The pictures of the GIFs that you sent last or keep, see gifs.ts. */
export const gifPreviews = localDb('atrium-gifs', 'previews')

/** The groups of the GIF picker as they were the last time, by what they search for. */
export const gifGroups = localDb('atrium-gif-groups', 'groups')

export interface KeptGroup {
  at: number
  /** With their pictures. */
  gifs: Gif[]
}

/** For who signs out: the GIFs you used say something about you. */
export async function clearGifPreviews(): Promise<void> {
  await Promise.all([
    gifPreviews('readwrite', (s) => s.clear()),
    gifGroups('readwrite', (s) => s.clear()),
  ])
}
