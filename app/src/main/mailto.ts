import { app, type WebContents } from 'electron'
import { IPC } from '../shared/ipc'
import { isMailto, mailtoFrom } from './util/mailto'

/** Mail addresses that were clicked in other programs, kept until the window can take them. */
export class Mailto {
  private waiting: string | null = null
  private listener: WebContents | null = null

  constructor(private readonly showWindow: () => void) {}

  /** From the start of the app. macOS says it with an event, which can come before it is ready. */
  start(): void {
    this.waiting = mailtoFrom(process.argv)
    app.on('open-url', (event, url) => {
      event.preventDefault()
      this.open(url)
    })
  }

  /** The arguments of a second start. */
  openFrom(argv: readonly string[]): void {
    this.open(mailtoFrom(argv))
  }

  private open(url: string | null): void {
    if (!isMailto(url)) return
    this.waiting = url
    if (app.isReady()) this.showWindow()
    this.pass()
  }

  /** The page of the main window listens now; it says so again after a reload. */
  listens(contents: WebContents): void {
    if (this.listener !== contents) {
      this.listener = contents
      const gone = (): void => {
        if (this.listener === contents) this.listener = null
      }
      contents.on('did-start-navigation', (details) => {
        if (details.isMainFrame && !details.isSameDocument) gone()
      })
      contents.on('destroyed', gone)
    }
    this.pass()
  }

  private pass(): void {
    if (!this.waiting || !this.listener || this.listener.isDestroyed()) return
    this.listener.send(IPC.mailto, this.waiting)
    this.waiting = null
  }

  /** Whether mail addresses open in Atrium. Changes that only when a person chose it. */
  asDefault(choose: boolean): boolean {
    // A development build would leave the path of Electron itself behind.
    if (choose && app.isPackaged) app.setAsDefaultProtocolClient('mailto')
    return app.isDefaultProtocolClient('mailto')
  }
}
