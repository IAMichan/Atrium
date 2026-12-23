import { readdir, rm } from 'node:fs/promises'
import { join } from 'node:path'
import {
  app,
  session,
  type BrowserWindow,
  type Session,
  type WebContents,
  type WebPreferences,
  type WindowOpenHandlerResponse,
} from 'electron'
import type { MailWebBox } from '../shared/ipc'
import { applyProxy } from './proxy'
import { openExternalSafely } from './security'
import { isHttps, mailPartition, partitionFolder, popupTarget } from './util/mailWebUrls'
import { sanitizeFileName } from './util/names'
import { browserUserAgent } from './util/userAgent'

/** Putting text on the clipboard; reading it is another permission. */
const COPY = 'clipboard-sanitized-write'
const MAX_WINDOWS = 5

/** Pages a person looks at. Only these may start a download; one that Atrium drives may not. */
const userPages = new WeakSet<WebContents>()
const ready = new Map<string, Session>()

/** Everything a page of a mailbox gets: no preload, so never the bridge of Atrium. */
export const pagePreferences = (ses: Session): WebPreferences => ({
  session: ses,
  sandbox: true,
  contextIsolation: true,
  nodeIntegration: false,
  nodeIntegrationInSubFrames: false,
  webviewTag: false,
  navigateOnDragDrop: false,
  safeDialogs: true,
})

/** The session of a mailbox, which stays on this computer so people stay signed in. */
export async function mailSession(id: string): Promise<Session> {
  let ses = ready.get(id)
  if (!ses) {
    ses = session.fromPartition(mailPartition(id))
    ready.set(id, ses)
    ses.setUserAgent(browserUserAgent(ses.getUserAgent()))
    ses.setPermissionRequestHandler((_wc, permission, callback) => callback(permission === COPY))
    ses.setPermissionCheckHandler((_wc, permission) => permission === COPY)
    ses.setDevicePermissionHandler(() => false)
    ses.on('will-download', (event, item, contents) => {
      if (!contents || !userPages.has(contents)) {
        event.preventDefault()
        return
      }
      // Without a path Electron asks for one.
      item.setSaveDialogOptions({
        defaultPath: join(app.getPath('downloads'), sanitizeFileName(item.getFilename())),
      })
    })
  }
  await applyProxy(ses).catch(() => undefined)
  return ses
}

/** After a change of the proxy; connections that are open would keep the old one. */
export async function renewMailProxies(): Promise<void> {
  for (const ses of ready.values()) {
    await applyProxy(ses).catch(() => undefined)
    await ses.closeAllConnections().catch(() => undefined)
  }
}

export async function clearMailSession(id: string): Promise<void> {
  const ses = ready.get(id) ?? session.fromPartition(mailPartition(id))
  await ses.closeAllConnections()
  await ses.clearData()
  await ses.clearStorageData()
  await ses.clearCache()
  await ses.clearAuthCache()
  await ses.cookies.flushStore()
}

/** Sign-ins of mailboxes that were removed while Atrium was closed. Only before any is in use. */
export async function removeLeftSessions(used: string[]): Promise<void> {
  const root = join(app.getPath('sessionData'), 'Partitions')
  const keep = new Set([...used, ...ready.keys()].map(partitionFolder))
  const names = await readdir(root).catch(() => [])
  for (const name of names) {
    if (!/^mail-[a-z0-9_-]{1,64}$/.test(name) || keep.has(name)) continue
    await rm(join(root, name), { recursive: true, force: true }).catch(() => undefined)
  }
}

/** Top-level pages are https only. Any host: an organisation signs in on its own page. */
function guardNavigation(contents: WebContents): void {
  contents.on('will-navigate', (event) => {
    if (!isHttps(event.url)) event.preventDefault()
  })
  contents.on('will-redirect', (event) => {
    if (event.isMainFrame && !isHttps(event.url)) event.preventDefault()
  })
  contents.on('will-attach-webview', (event) => event.preventDefault())
}

/** A page that Atrium drives by itself opens nothing and saves nothing. */
export function guardHelper(contents: WebContents): void {
  guardNavigation(contents)
  contents.setWindowOpenHandler(() => ({ action: 'deny' }))
}

/** A page a person uses. Windows it opens share its sign-in and are in `windows` while open. */
export function guardUserPage(
  contents: WebContents,
  box: MailWebBox,
  windows: Set<BrowserWindow>,
  inView: () => boolean,
): void {
  const guard = (page: WebContents): void => {
    userPages.add(page)
    guardNavigation(page)
    page.setWindowOpenHandler(({ url }): WindowOpenHandlerResponse => {
      const target = popupTarget(box, url, page.getURL())
      if (target === 'deny' || !inView()) return { action: 'deny' }
      if (target === 'browser') {
        openExternalSafely(url)
        return { action: 'deny' }
      }
      if (windows.size >= MAX_WINDOWS) return { action: 'deny' }
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          width: 900,
          height: 720,
          title: box.name,
          autoHideMenuBar: true,
          webPreferences: pagePreferences(contents.session),
        },
      }
    })
    page.on('did-create-window', (win) => {
      windows.add(win)
      win.on('closed', () => windows.delete(win))
      win.setMenu(null)
      // The page must not name the window: the host is what a person can trust.
      win.on('page-title-updated', (event) => event.preventDefault())
      win.webContents.on('did-navigate', (_event, url) => {
        if (isHttps(url)) win.setTitle(`${box.name} · ${new URL(url).hostname}`)
      })
      guard(win.webContents)
    })
  }
  guard(contents)
}
