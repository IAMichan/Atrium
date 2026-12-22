import type { BrowserWindow } from 'electron'
import type { CoreSupervisor } from '../core'
import type { CoreConnection } from '../../shared/ipc'
import { SnapchatPage, wipeSession, type PageEvent } from './page'
import { validSession } from './urls'

/** Longer than the core holds a request without news. */
const POLL_TIMEOUT_MS = 40_000
const RETRY_MS = 2000

interface Command {
  id: string
  network: string
  session: string
  op: string
  args?: Record<string, unknown>
}

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * Runs Snapchat for Web for the core (see core/internal/webhost): collects its requests, passes them
 * to the page of the account and sends back what the page reports.
 */
export class SnapchatHost {
  private pages = new Map<string, SnapchatPage>()
  private outbox: Array<PageEvent & { session: string }> = []
  private sending = false
  private stopped = false

  constructor(
    private readonly core: CoreSupervisor,
    private readonly parent: () => BrowserWindow | null,
  ) {}

  async run(): Promise<void> {
    while (!this.stopped) {
      try {
        const core = await this.core.connection()
        const answer = await this.post(core, 'poll', {})
        const { commands } = (await answer.json()) as { commands: Command[] }
        for (const command of commands) void this.handle(core, command)
      } catch {
        // The core restarts, or gave up. Its next start asks for the pages again.
        await wait(RETRY_MS)
      }
    }
  }

  stop(): void {
    this.stopped = true
    for (const page of [...this.pages.values()]) page.close()
  }

  private async post(core: CoreConnection, path: string, body: unknown): Promise<Response> {
    const res = await fetch(`${core.baseUrl}/v1/webhost/${path}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${core.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(POLL_TIMEOUT_MS),
    })
    if (!res.ok) throw new Error(`The core answered ${res.status}`)
    return res
  }

  private async handle(core: CoreConnection, command: Command): Promise<void> {
    let result: { data?: unknown; error?: string }
    try {
      result = { data: await this.execute(command) }
    } catch (error) {
      result = { error: error instanceof Error ? error.message : String(error) }
    }
    await this.post(core, `results/${command.id}`, result).catch(() => undefined)
  }

  private async execute({ network, session, op, args }: Command): Promise<unknown> {
    if (network !== 'snapchat' || !validSession(session)) throw new Error('Unknown request')
    const page = this.pages.get(session)
    switch (op) {
      case 'signin':
        page?.close()
        await this.create(session).openForSignIn(this.parent())
        return null
      case 'open':
        if (!page) await this.create(session).openInBackground()
        else if (args?.fresh && page.isReady) await page.call('refresh', {})
        return null
      case 'close':
        page?.close()
        if (args?.wipe) await wipeSession(session)
        return null
      default:
        if (!page?.isReady) throw new Error('Snapchat is still starting')
        return page.call(op, args)
    }
  }

  private create(session: string): SnapchatPage {
    const page: SnapchatPage = new SnapchatPage(
      session,
      (event) => this.emit(session, event),
      () => {
        if (this.pages.get(session) === page) this.pages.delete(session)
      },
    )
    this.pages.set(session, page)
    return page
  }

  /** Events go out one request at a time, so they arrive in order. */
  private emit(session: string, event: PageEvent): void {
    this.outbox.push({ session, ...event })
    if (!this.sending) void this.flush()
  }

  private async flush(): Promise<void> {
    this.sending = true
    while (this.outbox.length && !this.stopped) {
      const events = this.outbox.splice(0)
      try {
        await this.post(await this.core.connection(), 'events', { events })
      } catch {
        // A core that starts again asks for everything itself.
      }
    }
    this.sending = false
  }
}
