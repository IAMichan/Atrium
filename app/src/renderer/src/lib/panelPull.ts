/** This far below its lowest place, or a flick, closes it. */
const CLOSE_AT = 90
const FLICK = 0.5
/** Less is a flick by accident. */
const FLICK_FROM = 24

export type PanelPlace = 'closed' | 'low' | 'high'

/**
 * Where a panel at the bottom goes when the finger lets go. `start` is the height it had, `down`
 * how far it was pulled (up is negative) and `ms` how long that took.
 */
export function placeAfterPull(pull: {
  start: number
  down: number
  ms: number
  low: number
  high: number
}): PanelPlace {
  const { start, down, low, high } = pull
  const height = start - down
  const flick = Math.abs(down) > FLICK_FROM && Math.abs(down) / Math.max(1, pull.ms) > FLICK
  if (low - height > CLOSE_AT) return 'closed'
  if (flick && down < 0) return 'high'
  // From high a flick down goes one step, unless it was already past the low place.
  if (flick) return start > low && height > low ? 'low' : 'closed'
  return height > (low + high) / 2 ? 'high' : 'low'
}
