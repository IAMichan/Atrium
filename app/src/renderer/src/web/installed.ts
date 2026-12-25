import { keepLook } from './look'
import { followManifest, followPicture } from './startScreen'

/** True when Atrium was opened from its icon on the home screen, without the bars of a browser. */
export const isInstalled = (): boolean =>
  window.matchMedia('(display-mode: standalone)').matches ||
  (navigator as { standalone?: boolean }).standalone === true

/** An iPhone or iPad. */
export const isAppleTouch = (): boolean =>
  /iPhone|iPad|iPod/.test(navigator.userAgent) ||
  // An iPad says that it is a Mac.
  (navigator.userAgent.includes('Macintosh') && navigator.maxTouchPoints > 1)

/**
 * Gives the bar of the phone above Atrium and its start screen the colour of the page, and keeps the
 * look for the next visit.
 */
export function followTheme(): () => void {
  const root = document.documentElement
  let meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')
  if (!meta) {
    meta = document.createElement('meta')
    meta.name = 'theme-color'
    document.head.append(meta)
  }
  const bar = meta
  let timer: ReturnType<typeof setTimeout> | undefined
  const paint = (): void => {
    bar.content = getComputedStyle(root).getPropertyValue('--bg').trim()
    clearTimeout(timer)
    timer = setTimeout(() => {
      keepLook(bar.content)
      const scheme = root.dataset.theme === 'dark' ? 'dark' : 'light'
      followManifest(bar.content, scheme)
      if (isAppleTouch()) followPicture(scheme)
    }, 300)
  }
  const watch = new MutationObserver(paint)
  watch.observe(root, { attributes: true })
  paint()
  return () => {
    clearTimeout(timer)
    watch.disconnect()
  }
}
