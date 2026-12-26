/** Allows a few automatic retries within a time window, so recovery can never loop forever. */
export class RetryBudget {
  private stamps: number[] = []

  constructor(
    private readonly max: number,
    private readonly windowMs: number,
    private readonly now: () => number = Date.now,
  ) {}

  /** True when another retry is allowed; it is counted. */
  take(): boolean {
    const t = this.now()
    this.stamps = this.stamps.filter((s) => t - s < this.windowMs)
    if (this.stamps.length >= this.max) return false
    this.stamps.push(t)
    return true
  }
}

/** Errors worth a reload. ERR_ABORTED (-3) only means a newer navigation replaced this one. */
export function loadFailureNeedsRecovery(errorCode: number, isMainFrame: boolean): boolean {
  return isMainFrame && errorCode !== -3
}

/** A renderer that ended on purpose does not need recovery. */
export function crashNeedsRecovery(reason: string): boolean {
  return reason !== 'clean-exit'
}

/** The static page shown when the window keeps failing; its link loads the app again. */
export function failurePage(retryUrl: string): string {
  const esc = retryUrl.replace(/&/g, '&amp;').replace(/"/g, '&quot;')
  const html = `<!doctype html><meta charset="utf-8"><title>Atrium</title>
<style>body{font:15px system-ui,sans-serif;margin:0;display:grid;place-items:center;min-height:100vh;background:#fff;color:#1a1a1a}
@media(prefers-color-scheme:dark){body{background:#151515;color:#eee}}
main{max-width:30em;padding:2em}h1{font-size:1.3em;margin:0 0 .5em}
a{display:inline-block;margin-top:1em;padding:.5em 1em;background:#E5382B;color:#fff;text-decoration:none}</style>
<main><h1>Atrium could not show its window</h1>
<p>Something went wrong while loading the app. Your messages are still on this computer.</p>
<a href="${esc}">Try again</a></main>`
  return `data:text/html;charset=utf-8,${encodeURIComponent(html)}`
}
