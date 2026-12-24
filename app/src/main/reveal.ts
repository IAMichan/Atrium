import { WebContentsView, type BrowserWindow, type WebContents } from 'electron'

/** A page that is too busy to draw must not keep the window away. */
const MAX_WAIT_MS = 200
/** Any world but that of the page, which can be the mailbox of somebody else's site. */
const WORLD = 1001
/** The second frame only starts after the first one was handed over. */
const DRAWN = 'new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(0))))'

const revealing = new WeakSet<BrowserWindow>()

/** The page of the window, and a mailbox that is open in it. Others wait in a corner of 1 pixel. */
function pagesIn(win: BrowserWindow): WebContents[] {
  const { width, height } = win.getContentBounds()
  const views = win.contentView.children.filter((view): view is WebContentsView => {
    if (!(view instanceof WebContentsView)) return false
    const { x, y } = view.getBounds()
    return x < width - 1 && y < height - 1
  })
  return [win.webContents, ...views.map((view) => view.webContents)]
}

/**
 * Shows a window that was hidden. Chromium throws the picture of a hidden window away, and Windows
 * shows an empty, white one until there is a new picture. So the window is see-through until its
 * pages have drawn. Only on Windows: Linux cannot make a window see-through.
 */
export async function reveal(win: BrowserWindow): Promise<void> {
  if (process.platform !== 'win32' || win.isVisible() || revealing.has(win)) {
    win.show()
    win.focus()
    return
  }
  revealing.add(win)
  let timer: NodeJS.Timeout | undefined
  try {
    win.setOpacity(0)
    win.show()
    win.focus()
    await Promise.race([
      Promise.allSettled(
        pagesIn(win).map((page) => page.executeJavaScriptInIsolatedWorld(WORLD, [{ code: DRAWN }])),
      ),
      new Promise((done) => (timer = setTimeout(done, MAX_WAIT_MS))),
    ])
  } finally {
    clearTimeout(timer)
    revealing.delete(win)
    if (!win.isDestroyed()) win.setOpacity(1)
  }
}
