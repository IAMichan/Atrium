import { localDb } from './localDb'

/** The pictures of the GIFs that you sent last or keep, see gifs.ts. */
export const gifPreviews = localDb('atrium-gifs', 'previews')

/** For who signs out: the GIFs you used say something about you. */
export async function clearGifPreviews(): Promise<void> {
  await gifPreviews('readwrite', (s) => s.clear())
}
