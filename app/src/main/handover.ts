import type { WebContents } from 'electron'

/** Something from another program, kept until the page of the main window can take it. */
export class Handover<T> {
  private waiting: T | null = null
  private listener: WebContents | null = null

  constructor(private readonly channel: string) {}

  give(what: T): void {
    this.waiting = what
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
    this.listener.send(this.channel, this.waiting)
    this.waiting = null
  }
}
