/** What stays free between a menu and the edge of the window. */
export const EDGE = 8
/** Between the button and its menu, as in .menu.top and .menu.bottom. */
const GAP = 6

/** The side with room for the menu. When it fits on neither, the larger one, and then it scrolls. */
export function menuSide(
  side: 'top' | 'bottom',
  height: number,
  anchor: { top: number; bottom: number },
  windowHeight: number,
  /** What the phone itself takes, see safeArea. */
  safe = { top: 0, bottom: 0 },
): { side: 'top' | 'bottom'; maxHeight?: number } {
  const room = {
    top: anchor.top - safe.top - GAP - EDGE,
    bottom: windowHeight - safe.bottom - anchor.bottom - GAP - EDGE,
  }
  const other = side === 'top' ? 'bottom' : 'top'
  if (height <= room[side]) return { side }
  if (height <= room[other]) return { side: other }
  const larger = room[other] > room[side] ? other : side
  return { side: larger, maxHeight: Math.max(room[larger], 0) }
}
