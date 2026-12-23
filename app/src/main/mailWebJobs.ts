import type { MailWebBox, MailWebJob, MailWebRecent } from '../shared/ipc'
import { wait, type MailPage } from './mailWebPage'
import {
  COMMANDS,
  inboxTabs,
  notAsAsked,
  parseRow,
  readFacts,
  saysSaved,
  saysSent,
  tidy,
  type ComposeFacts,
  type MailRow,
  type Notices,
  type RawRow,
} from './util/mailWebRead'
import {
  composeUrl,
  folderUrl,
  gmailSearchUrl,
  messageUrl,
  sharedAddress,
  type MailFolder,
} from './util/mailWebUrls'

/** An empty list looks the same as one that is still on its way. */
const EMPTY_MS = 6000
const FIND_MS = 12_000
const EFFECT_MS = 8000
const NOTICE_MS = 15_000
/** Sending starts only with this much time left to see what comes of it. */
const SEND_NEEDS_MS = 20_000
/** Gmail has these on its buttons in every language. */
const GMAIL_ACT = { archive: '7', trash: '10', seen: '1', unread: '2' } as const

type Change = keyof typeof GMAIL_ACT
type Mail = NonNullable<MailWebJob['mail']>

/** What Atrium did last in the page, so the next job knows where it is. */
export interface JobPage {
  page: MailPage
  at: 'new' | 'inbox' | 'elsewhere'
  /** Set right before Send is pressed: from then on nobody may say that nothing was sent. */
  pressedSend: boolean
}

export class MailJob {
  private readonly page: MailPage
  private lang = ''

  constructor(
    private readonly box: MailWebBox,
    private readonly state: JobPage,
    private readonly until: number,
  ) {
    this.page = state.page
  }

  run(job: MailWebJob): Promise<unknown> {
    switch (job.action) {
      case 'list':
        return this.list(job.limit ?? 25)
      case 'search':
        return this.search(job.text ?? '', job.limit ?? 25)
      case 'read':
        return this.read(job.key ?? '')
      case 'send':
      case 'draft':
        if (!job.mail) throw new Error('There is no mail to write.')
        return this.write(job.mail, job.action)
      default:
        return this.change(job.key ?? '', job.action)
    }
  }

  private by(ms: number): number {
    return Math.min(this.until, Date.now() + ms)
  }

  private go(url: string, at: JobPage['at'] = 'elsewhere'): void {
    this.state.at = at
    this.page.go(url)
  }

  /** Waits until the page shows mail, or says clearly why it does not. */
  private async ready(): Promise<void> {
    let away = 0
    const status = await this.page.poll(async () => {
      const facts = await this.page.facts()
      if (!facts) return null
      const { status } = readFacts(this.box, facts)
      this.lang = facts.lang
      if (status === 'ready' || status === 'signed_out') return status
      // Passing by a sign-in page is normal, staying there is not.
      if (status !== 'elsewhere' || this.page.contents.isLoading()) away = 0
      else if ((away ||= Date.now()) < Date.now() - 5000) return 'signed_out'
      return null
    }, this.until)
    if (status === 'signed_out') {
      throw new Error(`You are signed out of ${this.box.name}. Open it in Atrium and sign in.`)
    }
    if (status) return
    throw new Error(
      this.page.alive
        ? `The page of ${this.box.name} took too long to open. Try again in a moment.`
        : `The page of ${this.box.name} could not be opened. Check your internet connection.`,
    )
  }

  private async rows(): Promise<MailRow[] | null> {
    const rows = await this.page.call<RawRow[]>('rows', this.page.kind)
    return rows && rows.map((row) => parseRow(row, this.lang))
  }

  /** The rows once they stay the same for a moment. */
  private async settledRows(accept: () => Promise<boolean> = async () => true): Promise<MailRow[]> {
    let before = ''
    let emptySince = 0
    const rows = await this.page.poll(async () => {
      const now = await this.rows()
      if (!now || !(await accept())) return null
      if (now.length === 0) {
        if (await this.page.call<boolean>('busy')) emptySince = 0
        else emptySince ||= Date.now()
        return emptySince && Date.now() - emptySince > EMPTY_MS ? now : null
      }
      emptySince = 0
      const keys = now.map((row) => row.key).join()
      const same = keys === before
      before = keys
      return same ? now : null
    }, this.until)
    if (!rows)
      throw new Error(`The list of ${this.box.name} did not appear. Try again in a moment.`)
    return rows
  }

  private async openFolder(folder: MailFolder): Promise<MailRow[]> {
    if (folder !== 'inbox' || this.state.at !== 'inbox') {
      this.go(folderUrl(this.box, folder, this.page.url), folder === 'inbox' ? 'inbox' : undefined)
      await this.leave()
    } else await this.page.call('scroll', this.page.kind, true)
    await this.ready()
    const rows = await this.settledRows()
    if (folder !== 'inbox') return rows
    const tabs = await this.tabs()
    return tabs && tabs.selected !== 'focused' ? this.openTab(tabs.focused) : rows
  }

  private async tabs(): Promise<ReturnType<typeof inboxTabs>> {
    const facts = await this.page.facts()
    return facts && inboxTabs(facts)
  }

  /** Another part of the inbox. Its rows come a moment after it is selected. */
  private async openTab(name: string): Promise<MailRow[]> {
    await this.page.call('remember', this.page.kind)
    if (!(await this.page.call<boolean>('pressTab', name))) {
      throw new Error(`The list of ${this.box.name} did not appear. Try again in a moment.`)
    }
    return this.settledRows(async () => {
      const now = await this.rows()
      return now?.length === 0 || !!(await this.page.call<boolean>('renewed', this.page.kind))
    })
  }

  /** The newest mail in the inbox, for each part of it. */
  async recent(limit: number): Promise<Omit<MailWebRecent, 'id'>[]> {
    const part = async (
      tab: MailWebRecent['tab'],
      first: MailRow[],
    ): Promise<Omit<MailWebRecent, 'id'>> => {
      const until = this.by(FIND_MS)
      const rows = await this.collect(first, (found) => found.size >= limit, until)
      // A page that is slow or still busy may have more than it showed.
      const all = rows.length < limit && Date.now() < until
      const complete = all && (await this.page.call<boolean>('busy')) === false
      await this.page.call('scroll', this.page.kind, true)
      return { tab, complete, messages: rows.slice(0, limit) }
    }
    const first = await this.openFolder('inbox')
    const tabs = await this.tabs()
    if (!tabs) return [await part('', first)]
    const out = [await part('focused', first)]
    out.push(await part('other', await this.openTab(tabs.other)))
    await this.openTab(tabs.focused)
    return out
  }

  /** Waits until the page of before is gone, so nothing is read from it. */
  private async leave(): Promise<void> {
    await wait(100)
    if (this.page.kind === 'gmail') await wait(300)
    else await this.page.poll(async () => !this.page.contents.isLoadingMainFrame(), this.until)
  }

  /** Long lists only have the rows that are in view, so scroll until there are enough. */
  private async collect(
    first: MailRow[],
    enough: (rows: Map<string, MailRow>) => boolean,
    until: number,
  ): Promise<MailRow[]> {
    const found = new Map(first.map((row) => [row.key, row]))
    let stuck = 0
    while (!enough(found) && stuck < 3 && Date.now() < until) {
      const moved = await this.page.call<boolean>('scroll', this.page.kind, false)
      await wait(moved ? 200 : 400)
      const size = found.size
      for (const row of (await this.rows()) ?? []) if (!found.has(row.key)) found.set(row.key, row)
      stuck = found.size > size ? 0 : stuck + 1
    }
    return [...found.values()]
  }

  private async upTo(first: MailRow[], limit: number): Promise<{ messages: MailRow[] }> {
    const rows = await this.collect(first, (found) => found.size >= limit, this.by(FIND_MS))
    await this.page.call('scroll', this.page.kind, true)
    return { messages: rows.slice(0, limit) }
  }

  private async list(limit: number): Promise<{ messages: MailRow[] }> {
    const parts = await this.recent(limit)
    const messages = parts.flatMap((part) => part.messages as MailRow[])
    // Two parts become one list, unless a time in it could not be read.
    if (parts.length > 1 && messages.every((m) => m.date)) messages.sort((a, b) => b.date - a.date)
    return { messages: messages.slice(0, limit) }
  }

  private async search(text: string, limit: number): Promise<{ messages: MailRow[] }> {
    if (this.state.at === 'new') this.go(folderUrl(this.box, 'inbox', this.page.url), 'inbox')
    await this.ready()
    if (this.page.kind === 'gmail') {
      await this.page.call('remember', 'gmail')
      this.go(gmailSearchUrl(this.box, text, this.page.url))
      await this.leave()
      await this.ready()
      return this.upTo(await this.settledRows(), limit)
    }
    await this.settledRows()
    await this.page.call('remember', this.page.kind)
    this.state.at = 'elsewhere'
    if (!(await this.page.call<boolean>('search', text))) {
      throw new Error(`Atrium did not find where to search in the page of ${this.box.name}.`)
    }
    // Rows of before must never pass for results: wait for new ones, or for none.
    const rows = await this.settledRows(async () => {
      const now = await this.rows()
      return now?.length === 0 || !!(await this.page.call<boolean>('renewed', this.page.kind))
    })
    return this.upTo(rows, limit)
  }

  /** Finds a message in what the page shows, and else in the inbox. */
  private async locate(key: string): Promise<MailRow | null> {
    if (this.state.at !== 'new') {
      const here = (await this.rows())?.find((row) => row.key === key)
      if (here) return here
    }
    const rows = await this.openFolder('inbox')
    const look = async (first: MailRow[]): Promise<MailRow | null> => {
      const all = await this.collect(first, (found) => found.has(key), this.by(FIND_MS))
      return all.find((row) => row.key === key) ?? null
    }
    const found = await look(rows)
    const tabs = found ? null : await this.tabs()
    return tabs ? look(await this.openTab(tabs.other)) : found
  }

  private notFound(): Error {
    return new Error(`That mail is not in ${this.box.name} any more. List or search again.`)
  }

  private async read(key: string): Promise<unknown> {
    // Gmail has an address for every mail. Elsewhere a press on the row is what surely works.
    const row = this.page.kind === 'gmail' ? null : await this.locate(key)
    if (row) {
      const open = await this.page.call<{ here: boolean }>('message', this.page.kind, key)
      if (!open?.here) {
        await this.page.call('remember', this.page.kind)
        await this.page.call('open', this.page.kind, key)
      }
      const message = await this.message(key, !open?.here)
      return {
        subject: message.subject || row.subject,
        from: row.from,
        date_text: row.date_text,
        text: message.text,
      }
    }
    await this.openByAddress(key)
    const { subject, from, date, text } = await this.message(key, false)
    return { subject, from, date_text: date, text }
  }

  private async openByAddress(key: string): Promise<void> {
    const url = messageUrl(this.box, key, this.page.url)
    if (!url) throw this.notFound()
    this.go(url)
    await this.leave()
    await this.ready()
  }

  private async message(
    key: string,
    fresh: boolean,
  ): Promise<{ subject: string; from: string; date: string; text: string }> {
    let before = ''
    const message = await this.page.poll(async () => {
      const now = await this.page.call<{
        here: boolean
        fresh: boolean
        subject: string
        from: string
        date: string
        text: string
      }>('message', this.page.kind, key)
      if (!now?.here || !now.text || (fresh && !now.fresh)) return null
      const same = now.text === before
      before = now.text
      return same ? now : null
    }, this.by(FIND_MS))
    if (!message) throw new Error(`${this.box.name} did not show that mail. List or search again.`)
    return message
  }

  private async change(key: string, change: Change): Promise<{ done: true }> {
    if (this.page.kind === 'gmail') return this.changeInGmail(key, change)
    const row = await this.locate(key)
    if (!row) throw this.notFound()
    const as = change === 'unread'
    if (change === 'seen' || change === 'unread') {
      if (row.unread === as) return { done: true }
    }
    const done = async (): Promise<boolean> => {
      const rows = await this.rows()
      if (!rows) return false
      const now = rows.find((r) => r.key === key)
      return change === 'seen' || change === 'unread' ? now?.unread === as : !now
    }
    if (!(await this.pressCommand(key, change, done))) {
      throw new Error(`Atrium did not find the button for this in the page of ${this.box.name}.`)
    }
    if (await this.page.poll(done, this.by(EFFECT_MS))) return { done: true }
    throw new Error(
      `The page of ${this.box.name} did not show that it worked. Look there before you try again.`,
    )
  }

  /** Presses the command once: a second press could hit the next message. */
  private async pressCommand(
    key: string,
    change: Change,
    done: () => Promise<boolean>,
  ): Promise<boolean> {
    const { kind } = this.page
    const pattern = COMMANDS[change]
    if (await this.page.call<boolean>('command', kind, key, pattern)) return true
    await this.page.call('open', kind, key)
    const pressed = await this.page.poll(
      async () =>
        // Opening a mail may already have marked it as read.
        (change === 'seen' && (await done())) ||
        (await this.page.call<boolean>('command', kind, key, pattern)),
      this.by(3000),
    )
    if (pressed) return true
    await this.page.call('menu', kind, key)
    return !!(await this.page.poll(
      () => this.page.call<boolean>('menuCommand', pattern),
      this.by(3000),
    ))
  }

  private async changeInGmail(key: string, change: Change): Promise<{ done: true }> {
    await this.openByAddress(key)
    await this.message(key, false)
    // Gmail marks a mail as read when it opens.
    if (change === 'seen') return { done: true }
    const pressed = await this.page.poll(
      () => this.page.call<boolean>('command', 'gmail', key, COMMANDS[change], GMAIL_ACT[change]),
      this.by(4000),
    )
    if (!pressed) {
      throw new Error(`Atrium did not find the button for this in the page of ${this.box.name}.`)
    }
    // Each of these closes the mail and goes back to the list.
    const left = await this.page.poll(async () => {
      const now = await this.page.call<{ here: boolean }>('message', 'gmail', key)
      return !!now && !now.here
    }, this.by(EFFECT_MS))
    if (left) return { done: true }
    throw new Error(
      `The page of ${this.box.name} did not show that it worked. Look there before you try again.`,
    )
  }

  private async withSubject(folder: MailFolder, subject: string): Promise<Set<string>> {
    const rows = await this.openFolder(folder)
    const same = rows.filter((row) => !subject || tidy(row.subject).endsWith(tidy(subject)))
    return new Set(same.map((row) => row.key))
  }

  private async write(mail: Mail, action: 'send' | 'draft'): Promise<{ done: true }> {
    const folder = action === 'send' ? 'sent' : 'drafts'
    // What is there now, to know the new one by when the page itself says nothing.
    const before = await this.withSubject(folder, mail.subject)
    this.go(composeUrl(this.box, mail, this.page.url))
    await this.leave()
    await this.ready()
    await this.fill(mail, action === 'draft')

    if (action === 'draft') {
      await this.page.call('save')
      const saved = await this.page.poll(() => this.sees(saysSaved), this.by(NOTICE_MS))
      if (saved || (await this.appeared(folder, mail.subject, before))) return { done: true }
      throw new Error(`The page of ${this.box.name} did not show that the draft was saved.`)
    }

    const old = await this.page.call<Notices>('notices')
    if (this.until - Date.now() < SEND_NEEDS_MS || !old || saysSent(old)) {
      throw new Error(`${this.box.name} was too slow to send this mail. Nothing was sent.`)
    }
    this.state.pressedSend = true
    if ((await this.page.call<boolean>('send', COMMANDS.send)) === false) {
      this.state.pressedSend = false
      throw new Error(
        `Atrium did not find the Send button in the page of ${this.box.name}. Nothing was sent.`,
      )
    }
    const sent = await this.page
      .poll(() => this.sees(saysSent), this.by(NOTICE_MS))
      .catch(() => null)
    if (sent) return { done: true }
    const page = await this.page.call<Notices>('notices')
    // An open mail means the page asks or refuses something: leave it, and do not say it went.
    if (page && !page.composing) {
      const seen = await this.appeared(folder, mail.subject, before).catch(() => false)
      if (seen) return { done: true }
    }
    throw new Error(
      `${this.box.name} did not show that the mail was sent. Look in your sent mail before you try again.`,
    )
  }

  private async sees(says: (notices: Notices) => boolean): Promise<boolean> {
    const notices = await this.page.call<Notices>('notices')
    return !!notices && says(notices)
  }

  private async appeared(
    folder: MailFolder,
    subject: string,
    before: Set<string>,
  ): Promise<boolean> {
    // Without a subject any other mail that comes in would count.
    if (!subject) return false
    return [...(await this.withSubject(folder, subject))].some((key) => !before.has(key))
  }

  /** Makes the page hold exactly this mail, or gives up before anything is sent. */
  private async fill(mail: Mail, touch: boolean): Promise<void> {
    const look = (): Promise<ComposeFacts | null> => this.page.call<ComposeFacts>('compose')
    const opened = await this.page.poll(async () => {
      const page = await look()
      return page?.open ? page : null
    }, this.by(FIND_MS))
    if (!opened) {
      throw new Error(`${this.box.name} did not open a new mail. Nothing was sent.`)
    }
    // The page fills in the address by itself, a moment after it opens.
    let wrong = notAsAsked(opened, mail)
    const good = async (): Promise<boolean> => {
      const page = await look()
      if (page) wrong = notAsAsked(page, mail)
      return !!page && wrong.length === 0
    }
    await this.page.poll(good, this.by(2500))

    for (const kind of ['to', 'cc', 'bcc'] as const) {
      if (!wrong.includes(kind) || mail[kind].length === 0) continue
      const page = await look()
      // Only an empty field: adding to a half filled one could address someone twice.
      if (page && (page[kind].people > 0 || page[kind].emails.length > 0)) continue
      const people = `${mail[kind].map((p) => p.email).join('; ')};`
      await this.page.poll(() => this.page.call<boolean>('addPeople', kind, people), this.by(2000))
    }
    // A page keeps a draft only after a change.
    if (touch || wrong.includes('subject')) await this.page.call('setSubject', mail.subject)
    if (wrong.includes('body')) await this.page.call('setBody', mail.text)

    if (!(await this.page.poll(good, this.by(5000)))) {
      const what = { to: 'To', cc: 'Cc', bcc: 'Bcc', subject: 'the subject', body: 'the text' }
      throw new Error(
        `The page of ${this.box.name} did not take ${wrong.map((w) => what[w]).join(', ')} as asked. Nothing was sent.`,
      )
    }
    const shared = sharedAddress(this.box)
    if (shared && !(await look())?.emails.includes(shared)) {
      throw new Error(
        `The page does not show that this mail goes out from ${shared}. Nothing was sent. Write it in Atrium yourself.`,
      )
    }
  }
}
