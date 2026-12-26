import type { BrowserWindow } from 'electron'

/**
 * The windows beside the app that show what somebody sent: documents, and what the page of a web
 * mailbox opens. They have no lock screen of their own, so they go out of sight while Atrium is
 * locked.
 */
const windows = new Set<BrowserWindow>()
const away = new Set<BrowserWindow>()
/** The pages of the app that say they are locked. */
const lockedPages = new Set<number>()
let locked = false

function putAway(win: BrowserWindow): void {
  if (!locked || !win.isVisible()) return
  away.add(win)
  win.hide()
}

export function hideWithTheLock(win: BrowserWindow): void {
  windows.add(win)
  win.on('show', () => putAway(win))
  win.on('closed', () => {
    windows.delete(win)
    away.delete(win)
  })
  putAway(win)
}

/**
 * A page of the app was locked or opened. A new chat window can start locked while the others are
 * open, so Atrium is locked when all of its pages are.
 */
export function pageLocked(page: number, on: boolean, pages: readonly number[]): void {
  if (on) lockedPages.add(page)
  else lockedPages.delete(page)
  locked = on && pages.every((id) => lockedPages.has(id))
  if (locked) {
    for (const win of windows) putAway(win)
  } else if (!on) {
    for (const win of away) win.showInactive()
    away.clear()
  }
}
