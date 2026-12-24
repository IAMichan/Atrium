import { BaseWindow, WebContentsView, session, type Session } from 'electron'
import { applyProxy } from '../proxy'
import { loginTitle } from '../util/loginScope'
import { browserUserAgent } from '../util/userAgent'
import { keepSignedIn } from './cookies'
import script from './inject.js?raw'
import { placeOf, SIGN_IN_URL, WEB_URL } from './urls'

const HANDLE = "globalThis[Symbol.for('atrium.snapchat')]"
/** The script answers within 20 seconds, also when nothing happened. */
const NEXT_MS = 40_000
/** A long video takes a while to come in. */
const FILE_MS = 170_000
const READY_MS = 90_000

export interface PageEvent {
  type: string
  data?: unknown
}

interface StateData {
  status: string
  error?: string
}

export function snapchatSession(key: string): Session {
  return session.fromPartition(`persist:snapchat-${key}`)
}

export async function wipeSession(key: string): Promise<void> {
  const ses = snapchatSession(key)
  ses.cookies.removeAllListeners('changed')
  await ses.clearStorageData()
  await ses.clearCache()
}

function timeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout
  return Promise.race([
    promise,
    new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => reject(new Error('Snapchat did not answer')), ms)
    }),
  ]).finally(() => clearTimeout(timer))
}

/**
 * Snapchat for Web of one account. It lives in a view without a window, so it does not count as an
 * open window of the app. Only for signing in does the view move into a window for a moment.
 */
export class SnapchatPage {
  private readonly view: WebContentsView
  private window: BaseWindow | null = null
  /** Counts page loads: whatever belongs to an earlier page stops. */
  private load = 0
  private closed = false
  private readyTimer: NodeJS.Timeout | null = null
  private ready = false

  constructor(
    key: string,
    private readonly emit: (event: PageEvent) => void,
    /** Called once, when the page is of no more use. */
    private readonly gone: () => void,
  ) {
    const ses = snapchatSession(key)
    // Sign-in pages treat "Electron" and unknown app names as a bot or an embedded browser.
    ses.setUserAgent(browserUserAgent(ses.getUserAgent()))
    ses.setPermissionRequestHandler((_wc, _permission, callback) => callback(false))
    ses.setPermissionCheckHandler(() => false)
    ses.removeAllListeners('will-download')
    ses.on('will-download', (event) => event.preventDefault())
    keepSignedIn(ses)
    this.view = new WebContentsView({
      webPreferences: {
        session: ses,
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        // Nobody looks at it, but messages have to come in all the same.
        backgroundThrottling: false,
      },
    })
    const wc = this.view.webContents
    wc.setAudioMuted(true)
    wc.setWindowOpenHandler(({ url }) => {
      if (this.window && url.startsWith('https://')) void wc.loadURL(url).catch(() => undefined)
      return { action: 'deny' }
    })
    wc.on('will-navigate', (event, url) => {
      if (!url.startsWith('https://')) event.preventDefault()
    })
    wc.on('will-redirect', (event) => {
      if (event.isMainFrame && !event.url.startsWith('https://')) event.preventDefault()
    })
    wc.on('will-attach-webview', (event) => event.preventDefault())
    wc.on('did-navigate', (_event, url) => this.arrived(url))
    wc.on('dom-ready', () => void this.connect())
    wc.on('did-fail-load', (_event, code, _text, _url, isMainFrame) => {
      // -3 is a load that made way for another one.
      if (isMainFrame && code !== -3) this.fail('')
    })
    wc.on('render-process-gone', () => this.fail(''))
  }

  /** Whether the page is up. Asking again then only has to repeat where things stand. */
  get isReady(): boolean {
    return this.ready
  }

  async openInBackground(): Promise<void> {
    this.emitState('connecting')
    this.expectReady()
    await this.go(WEB_URL)
  }

  /** Opens the sign-in page in a window. It closes when the web client has started. */
  async openForSignIn(parent: BaseWindow | null): Promise<void> {
    const win = new BaseWindow({
      width: 520,
      height: 760,
      parent: parent ?? undefined,
      title: loginTitle(SIGN_IN_URL),
      autoHideMenuBar: true,
      backgroundColor: '#ffffff',
    })
    this.window = win
    win.contentView.addChildView(this.view)
    const fit = (): void => {
      const { width, height } = win.getContentBounds()
      this.view.setBounds({ x: 0, y: 0, width, height })
    }
    fit()
    win.on('resize', fit)
    win.on('focus', () => {
      if (!this.closed) this.view.webContents.focus()
    })
    win.on('close', () => {
      if (this.window !== win) return
      this.window = null
      win.contentView.removeChildView(this.view)
      this.emitState('closed')
      this.close()
    })
    await this.go(SIGN_IN_URL)
  }

  call(op: string, args: unknown): Promise<unknown> {
    const code = `${HANDLE}.call(${JSON.stringify(op)}, ${JSON.stringify(args ?? {})})`
    return timeout(this.run(code), op === 'file' ? FILE_MS : NEXT_MS)
  }

  close(): void {
    if (this.closed) return
    this.closed = true
    this.ready = false
    this.load += 1
    if (this.readyTimer) clearTimeout(this.readyTimer)
    this.hideWindow()
    if (!this.view.webContents.isDestroyed()) this.view.webContents.close()
    this.gone()
  }

  private async go(url: string): Promise<void> {
    await applyProxy(this.view.webContents.session).catch(() => undefined)
    // A failed load is reported by did-fail-load, and a redirect half way is no failure.
    if (!this.closed) void this.view.webContents.loadURL(url).catch(() => undefined)
  }

  private run(code: string): Promise<unknown> {
    if (this.closed) return Promise.reject(new Error('Snapchat is closed'))
    return this.view.webContents.mainFrame.executeJavaScript(code)
  }

  private emitState(status: string, error?: string): void {
    this.emit({ type: 'state', data: { status, ...(error ? { error } : {}) } })
  }

  private fail(error: string): void {
    if (this.closed) return
    // While signing in the user sees the page and can try again there.
    if (this.window && !error) return
    this.emitState('error', error)
    this.close()
  }

  private expectReady(): void {
    if (this.readyTimer) clearTimeout(this.readyTimer)
    this.readyTimer = setTimeout(() => {
      if (!this.ready && !this.window) this.fail('')
    }, READY_MS)
  }

  private arrived(url: string): void {
    this.load += 1
    this.ready = false
    if (this.window) {
      this.window.setTitle(loginTitle(url))
      if (placeOf(url) === 'home') void this.go(SIGN_IN_URL)
    } else if (placeOf(url) !== 'web') this.signedOut()
  }

  private signedOut(): void {
    if (this.closed) return
    this.emitState('signed_out')
    this.close()
  }

  /** Starts the script in the web client and passes its events on for as long as the page is there. */
  private async connect(): Promise<void> {
    const wc = this.view.webContents
    if (this.closed || placeOf(wc.getURL()) !== 'web') return
    const load = this.load
    const current = (): boolean => !this.closed && load === this.load
    try {
      await this.run(script)
      while (current()) {
        const events = (await timeout(this.run(`${HANDLE}.next()`), NEXT_MS)) as PageEvent[]
        for (const event of events) if (current()) this.received(event)
      }
    } catch (error) {
      if (!current()) return
      console.error('[snapchat]', error)
      this.fail('')
    }
  }

  private received(event: PageEvent): void {
    if (event.type !== 'state') {
      this.emit(event)
      return
    }
    const { status, error } = event.data as StateData
    if (status === 'signed_out') {
      // The web client goes to another page by itself then; while signing in that is fine.
      if (!this.window) this.signedOut()
      return
    }
    if (status === 'error') {
      this.fail(error ?? '')
      return
    }
    this.ready = status === 'ready'
    if (this.ready) {
      this.hideWindow()
      void this.view.webContents.session.cookies.flushStore().catch(() => undefined)
    }
    this.emit(event)
  }

  /** Takes the view out of its window and puts Atrium in front, see loginWindow.ts. */
  private hideWindow(): void {
    const win = this.window
    if (!win) return
    this.window = null
    if (win.isDestroyed()) return
    const parent = win.getParentWindow()
    const wasInFront = win.isFocused()
    win.contentView.removeChildView(this.view)
    win.setParentWindow(null)
    win.hide()
    if (parent && !parent.isDestroyed()) {
      if (parent.isMinimized()) parent.restore()
      parent.show()
      if (wasInFront) parent.focus()
    }
    win.destroy()
  }
}
