import { randomUUID } from 'node:crypto'
import { BrowserWindow, session, type Session } from 'electron'
import { applyProxy } from './proxy'
import { browserUserAgent } from './util/userAgent'
import {
  allowedHosts,
  cookieDomainMatches,
  cookieScope,
  guardedScript,
  loginTitle,
  pageAllowed,
  redirectValue,
  requestAllowed,
} from './util/loginScope'
import type { CookieField, CookieSource, LoginWindowParams, LoginWindowResult } from '../shared/ipc'

const POLL_MS = 1000
const SETTLE_MS = 300
const TIMEOUT_MS = 10 * 60 * 1000
/** A script that gives up after this long was waiting for the user, not broken from the start. */
const WAITED_MS = 5000

function safeRegex(pattern: string | undefined): RegExp | null {
  if (!pattern) return null
  try {
    return new RegExp(pattern)
  } catch {
    return null
  }
}

function paramFrom(raw: string, name: string): string | undefined {
  const fromForm = new URLSearchParams(raw).get(name)
  if (fromForm) return fromForm
  try {
    const json = JSON.parse(raw) as Record<string, unknown>
    const value = json[name]
    return typeof value === 'string' ? value : undefined
  } catch {
    return undefined
  }
}

/**
 * Opens an isolated, non-persistent browser window so the user can sign in on a network's
 * own site, then collects the requested cookies, storage values and request data.
 * Everything is wiped when the window closes.
 */
export function openLoginWindow(
  params: LoginWindowParams,
  parent: BrowserWindow | null,
): Promise<LoginWindowResult> {
  let target: URL
  try {
    target = new URL(params.url)
  } catch {
    return Promise.resolve({ ok: false, cancelled: false, error: 'Invalid login URL' })
  }
  if (target.protocol !== 'https:') {
    return Promise.resolve({ ok: false, cancelled: false, error: 'Login pages must use https' })
  }

  const partition = `login-${randomUUID()}`
  const ses: Session = session.fromPartition(partition)
  // Sign-in pages treat "Electron" and unknown app names as a bot or an embedded browser.
  ses.setUserAgent(browserUserAgent(params.userAgent || ses.getUserAgent()))
  ses.setPermissionRequestHandler((_wc, _permission, callback) => callback(false))
  ses.setPermissionCheckHandler(() => false)

  const captured: Record<string, string> = {}
  const urlPattern = safeRegex(params.waitForUrlPattern)
  let reachedTarget = !urlPattern
  let finished = false

  const win = new BrowserWindow({
    width: 520,
    height: 720,
    parent: parent ?? undefined,
    modal: false,
    title: loginTitle(target.toString()),
    autoHideMenuBar: true,
    webPreferences: { partition, sandbox: true, contextIsolation: true, nodeIntegration: false },
  })
  // Sign-in flows often open pop-ups or redirect: keep them in this window.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) void win.loadURL(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith('https://')) event.preventDefault()
  })
  // The page must not rename the window: the host in the title is what the user can trust.
  win.on('page-title-updated', (event) => event.preventDefault())
  const retitle = (url: string): void => {
    if (!win.isDestroyed()) win.setTitle(loginTitle(url))
  }
  win.webContents.on('did-navigate', (_e, url) => retitle(url))
  win.webContents.on('did-redirect-navigation', (_e, url) => retitle(url))
  win.webContents.on('did-navigate-in-page', (_e, url) => retitle(url))
  win.webContents.on('will-attach-webview', (event) => event.preventDefault())

  const allowed = allowedHosts(
    target.hostname,
    params.fields.flatMap((f) => f.sources.map((s) => s.cookie_domain)),
  )

  const sourcesOf = (type: CookieSource['type']): Array<[CookieField, CookieSource]> =>
    params.fields.flatMap((f) =>
      f.sources.filter((s) => s.type === type).map((s): [CookieField, CookieSource] => [f, s]),
    )

  // Downloads have no place in a sign-in window.
  ses.on('will-download', (event) => event.preventDefault())

  ses.webRequest.onBeforeSendHeaders((details, callback) => {
    for (const [field, source] of sourcesOf('request_header')) {
      if (!requestAllowed(details.url, allowed)) break
      if (!safeRegex(source.request_url_regex)?.test(details.url)) continue
      const key = Object.keys(details.requestHeaders).find(
        (h) => h.toLowerCase() === source.name.toLowerCase(),
      )
      if (key) captured[field.id] = details.requestHeaders[key] ?? ''
    }
    callback({ requestHeaders: details.requestHeaders })
  })
  ses.webRequest.onBeforeRequest((details, callback) => {
    for (const [field, source] of sourcesOf('request_body')) {
      if (!requestAllowed(details.url, allowed)) break
      if (!safeRegex(source.request_url_regex)?.test(details.url)) continue
      const raw = (details.uploadData ?? [])
        .map((part) => (part.bytes ? Buffer.from(part.bytes).toString('utf8') : ''))
        .join('')
      const value = paramFrom(raw, source.name)
      if (value) captured[field.id] = value
    }
    callback({})
  })

  // Counts top-level navigations, so an answer that took a navigation to produce is thrown away.
  let navigations = 0
  win.webContents.on('did-start-navigation', (_e, _url, inPlace, isMainFrame) => {
    if (isMainFrame && !inPlace) navigations += 1
  })

  /**
   * Runs a script in the top frame only while it is on an allowed origin. The script checks the
   * origin again inside the page when it runs, and the answer is dropped when the page navigated
   * while it was away.
   */
  async function runChecked(code: string, failed?: () => void): Promise<unknown> {
    if (!pageAllowed(win.webContents.getURL(), allowed)) return null
    const before = navigations
    let result: unknown
    try {
      result = await win.webContents.mainFrame.executeJavaScript(guardedScript(code, allowed))
    } catch {
      if (navigations === before) failed?.()
      return null
    }
    if (navigations !== before || !pageAllowed(win.webContents.getURL(), allowed)) return null
    return result
  }

  /**
   * The script of the network may wait inside the page until there is something to give (Discord:
   * until the sign-in or the captcha is done). It runs once per page then: starting it again on
   * every poll would draw the captcha over and over. A navigation throws a waiting script away.
   * A captcha that expired or failed stays dead on its page, so the page loads again for a new one.
   */
  let waiting: { page: number; answer: Promise<unknown> } | null = null
  async function extract(code: string): Promise<unknown> {
    if (waiting?.page !== navigations) {
      const page = navigations
      const started = Date.now()
      const answer = runChecked(code, () => {
        if (!finished && !win.isDestroyed() && Date.now() - started > WAITED_MS)
          win.webContents.reload()
      })
      waiting = { page, answer }
      const release = (): void => {
        if (waiting?.answer === answer) waiting = null
      }
      void answer.then(release, release)
    }
    const { answer } = waiting ?? { answer: null }
    return Promise.race([
      answer,
      new Promise((resolve) => setTimeout(() => resolve(null), POLL_MS / 2)),
    ])
  }

  async function collect(): Promise<Record<string, string> | null> {
    const values: Record<string, string> = { ...captured }
    const currentUrl = win.webContents.getURL()
    for (const [field, source] of sourcesOf('cookie')) {
      const domain = cookieScope(source.cookie_domain, target.hostname)
      const cookies = await ses.cookies.get({ name: source.name })
      const match = cookies.find((c) => cookieDomainMatches(c.domain, domain))
      if (match) values[field.id] = match.value
    }
    // Scripts and storage are read only while the page itself is on an allowed origin.
    const onAllowedPage = pageAllowed(currentUrl, allowed)
    for (const [field, source] of sourcesOf('local_storage')) {
      if (!onAllowedPage) break
      const value = await runChecked(`localStorage.getItem(${JSON.stringify(source.name)})`)
      if (typeof value === 'string') values[field.id] = value
    }
    for (const [field, source] of sourcesOf('redirect_url')) {
      // With a pattern only the address that matched it counts, see onNavigated.
      if (source.request_url_regex) continue
      const fromParam = source.name ? new URL(currentUrl).searchParams.get(source.name) : null
      values[field.id] = fromParam ?? currentUrl
    }
    if (params.extractJs && onAllowedPage) {
      const extracted = await extract(params.extractJs)
      if (extracted && typeof extracted === 'object') {
        for (const [key, value] of Object.entries(extracted)) {
          if (typeof value === 'string') values[key] = value
        }
      }
    }
    const missing = params.fields.some((f) => f.required && !values[f.id])
    return missing ? null : values
  }

  return new Promise<LoginWindowResult>((resolve) => {
    /**
     * Hides the sign-in window and puts Atrium in front. When a child window that has the focus is
     * destroyed, Windows gives the focus to another program and Atrium ends up behind it, so it
     * looked as if Atrium went away right when the account was connected.
     */
    const handBack = (): void => {
      const wasInFront = !win.isDestroyed() && win.isFocused()
      if (!win.isDestroyed()) {
        win.setParentWindow(null)
        win.hide()
      }
      if (!parent || parent.isDestroyed()) return
      if (parent.isMinimized()) parent.restore()
      parent.show()
      if (wasInFront) parent.focus()
    }

    const finish = async (result: LoginWindowResult): Promise<void> => {
      if (finished) return
      finished = true
      clearInterval(poll)
      clearTimeout(timeout)
      handBack()
      resolve(result)
      await ses.clearStorageData().catch(() => undefined)
      await ses.clearCache().catch(() => undefined)
      if (!win.isDestroyed()) win.destroy()
    }

    const check = async (): Promise<void> => {
      if (finished || !reachedTarget || win.isDestroyed()) return
      const values = await collect()
      if (values) await finish({ ok: true, values })
    }

    const onNavigated = (url: string): void => {
      for (const [field, source] of sourcesOf('redirect_url')) {
        const value = redirectValue(url, source.name, safeRegex(source.request_url_regex), allowed)
        if (value) captured[field.id] = value
      }
      if (urlPattern?.test(url)) {
        reachedTarget = true
        setTimeout(() => void check(), SETTLE_MS)
      }
    }
    win.webContents.on('did-navigate', (_e, url) => onNavigated(url))
    win.webContents.on('did-navigate-in-page', (_e, url) => onNavigated(url))
    win.webContents.on('did-redirect-navigation', (_e, url) => onNavigated(url))

    const poll = setInterval(() => void check(), POLL_MS)
    const timeout = setTimeout(
      () => void finish({ ok: false, cancelled: false, error: 'Timed out waiting for sign-in' }),
      TIMEOUT_MS,
    )
    win.on('closed', () => void finish({ ok: false, cancelled: true }))
    void applyProxy(ses)
      .catch(() => undefined)
      .then(() => win.loadURL(target.toString()))
      .catch((error: Error) => {
        void finish({ ok: false, cancelled: false, error: error.message })
      })
  })
}
