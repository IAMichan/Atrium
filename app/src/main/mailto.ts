import { app, type WebContents } from 'electron'
import { IPC } from '../shared/ipc'
import { Handover } from './handover'
import { isMailto, mailtoFrom } from './util/mailto'

/** Mail addresses that were clicked in other programs. */
export class Mailto {
  private readonly page = new Handover<string>(IPC.mailto)

  constructor(private readonly showWindow: () => void) {}

  /** From the start of the app. macOS says it with an event, which can come before it is ready. */
  start(): void {
    const url = mailtoFrom(process.argv)
    if (url) this.page.give(url)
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
    if (app.isReady()) this.showWindow()
    this.page.give(url)
  }

  listens(contents: WebContents): void {
    this.page.listens(contents)
  }

  /** Whether mail addresses open in Atrium. Changes that only when a person chose it. */
  asDefault(choose: boolean): boolean {
    // A development build would leave the path of Electron itself behind.
    if (choose && app.isPackaged) app.setAsDefaultProtocolClient('mailto')
    return app.isDefaultProtocolClient('mailto')
  }
}
