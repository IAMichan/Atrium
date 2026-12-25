export interface Insets {
  top: number
  right: number
  bottom: number
  left: number
}

/** What the camera, the clock and the home bar of a phone take of the screen, in px. */
export function safeArea(): Insets {
  const style = getComputedStyle(document.documentElement)
  const of = (side: string): number => parseFloat(style.getPropertyValue(`--safe-${side}`)) || 0
  return { top: of('top'), right: of('right'), bottom: of('bottom'), left: of('left') }
}
