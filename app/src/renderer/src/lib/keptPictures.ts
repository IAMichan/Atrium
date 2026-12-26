/**
 * Pictures that stay in memory, so they show at once the next time. A browser gets the files of a
 * chat from the computer each time and keeps nothing of them itself.
 */
const LIMIT = 80
const kept = new Map<string, HTMLImageElement>()

/** Fetches it when it is not there yet. */
export function keepPicture(src: string): void {
  const picture = kept.get(src) ?? new Image()
  if (picture.src === '') {
    picture.onerror = () => kept.delete(src)
    picture.src = src
  }
  kept.delete(src)
  kept.set(src, picture)
  for (const oldest of kept.keys()) {
    if (kept.size <= LIMIT) break
    kept.delete(oldest)
  }
}
