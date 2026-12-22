import { isWebVersion } from '@/lib/web'
import type { MailWebJob, MailWebSettings, MailWebState, MailWebDoubt } from '@shared/ipc'
import { getClient } from '@/api/session'
import type {
  Mailbox,
  MailBody,
  MailboxPatch,
  MailFolder,
  MailMessage,
  MailPage,
  MailRole,
} from '@/api/mail'
import type { StreamEvent } from '@/api/types'
import { newTxnId } from '@/lib/id'
import {
  ALL_INBOXES,
  mergePage,
  personName,
  sameMail,
  sortBoxes,
  viewKey,
  viewQuery,
  type MailFilter,
  type MailPlace,
  type MailView,
} from '@/lib/mail'
import {
  draftText,
  isUntouched,
  loadMailDrafts,
  saveMailDrafts,
  type MailDraft,
} from '@/lib/mailDrafts'
import { saveMailFiles } from '@/lib/mailFiles'
import { loadMailWeb, saveMailWeb } from '@/lib/mailPrefs'
import { isQuiet } from '@/lib/prefs'
import { playSound } from '@/lib/sound'
import { omit } from './reducers'
import type { Get, Set as SetState } from './slice'

export interface MailList {
  ids: readonly string[]
  /** There is more on this computer. */
  more: boolean
  status: 'loading' | 'ready' | 'error'
  loadingMore: boolean
  /** The servers have nothing older. */
  complete: boolean
}

export interface MailState {
  /** The mailboxes were read at least once. Before that nothing may be concluded from an empty list. */
  loaded: boolean
  boxes: readonly Mailbox[]
  folders: Record<string, MailFolder[]>
  /** Every message in some list. Rows read their own, so a change renders one row. */
  messages: Record<string, MailMessage>
  lists: Record<string, MailList>
  bodies: Record<string, MailBody>
  /** Why a message could not be opened. */
  problems: Record<string, string>
  view: MailView
  /** The list on screen. While someone types a search this is the one before it, so nothing flickers. */
  showing: string
  /** The search that the servers do or did. */
  server: { key: string; busy: boolean } | null
  openId: string | null
  cursorId: string | null
  selected: readonly string[]
  web: Record<string, MailWebState>
  webSettings: MailWebSettings
  drafts: readonly MailDraft[]
  /** The draft that is open in the composer. */
  composing: string | null
}

export interface MailActions {
  loadMail(): Promise<void>
  mailEvent(event: StreamEvent, late?: boolean): void
  /** Shows the mail screen, or one place in it. */
  openMail(place?: MailPlace): void
  /** Opens what a notification was about: "mail:<message>" or "mailbox:<id>". */
  openMailLink(link: string): void
  setMailFilter(filter: MailFilter): void
  setMailSearch(text: string): void
  loadMailList(): Promise<void>
  loadMoreMail(): Promise<void>
  searchMailServers(): Promise<void>
  loadMailFolders(mailbox: string): Promise<void>
  openMessageMail(id: string): void
  closeMessageMail(): void
  loadMailBody(id: string): Promise<MailBody | null>
  moveMailCursor(delta: 1 | -1): void
  selectMail(id: string, range?: boolean): void
  clearMailSelection(): void
  markMail(ids: readonly string[], change: { unread?: boolean; starred?: boolean }): Promise<void>
  moveMail(ids: readonly string[], to: { role: MailRole } | { folder: MailFolder }): Promise<void>

  patchMailbox(id: string, patch: MailboxPatch): Promise<void>
  mailboxAdded(box: Mailbox): void
  setMailWeb(patch: Partial<MailWebSettings>): void
  mailWebState(state: MailWebState): void

  /** Opens the composer on a new draft and gives its id; null without a mailbox to send from. */
  startMail(fields: Partial<MailDraft>): string | null
  resumeMail(id: string): void
  patchDraft(id: string, patch: Partial<MailDraft>): void
  dropDraft(id: string): void
  /** Closes the composer. The draft stays, unless nothing was written in it. */
  closeComposer(): void
}

const PAGE = 50
/** The most one request gives. */
const MAX_PAGE = 200
const MAX_LISTS = 24
const MAX_BODIES = 40
const MAX_BULK = 500
const SETTLE_MS = 120
/** After a reconnect the stream first repeats what was missed. */
const LATE_JOB = 'Atrium was reconnecting. Try again.'

export function initialMail(): MailState {
  const view: MailView = { ...ALL_INBOXES, filter: 'all', search: '' }
  return {
    loaded: false,
    boxes: [],
    folders: {},
    messages: {},
    lists: {},
    bodies: {},
    problems: {},
    view,
    showing: viewKey(view),
    server: null,
    openId: null,
    cursorId: null,
    selected: [],
    web: {},
    webSettings: loadMailWeb(),
    drafts: loadMailDrafts(),
    composing: null,
  }
}

const NONE: readonly string[] = []

function groupBy<T>(list: readonly T[], key: (item: T) => string): Map<string, T[]> {
  const out = new Map<string, T[]>()
  for (const item of list) {
    const had = out.get(key(item))
    if (had) had.push(item)
    else out.set(key(item), [item])
  }
  return out
}

const reason = (error: unknown, fallback: string): string =>
  error instanceof Error && error.message && !/ failed \(\d{3}\)$/.test(error.message)
    ? error.message.replace(/^Error invoking remote method '[^']*': (Error: )?/, '')
    : fallback

const DONE: Record<MailRole, [string, (n: number) => string]> = {
  archive: ['Archived', (n) => `Archived ${n} mails`],
  trash: ['Moved to the trash', (n) => `Moved ${n} mails to the trash`],
  junk: ['Moved to junk', (n) => `Moved ${n} mails to junk`],
  inbox: ['Moved to the inbox', (n) => `Moved ${n} mails to the inbox`],
  sent: ['Moved', (n) => `Moved ${n} mails`],
  drafts: ['Moved', (n) => `Moved ${n} mails`],
}

const isDoubt = (data: unknown): data is MailWebDoubt =>
  typeof data === 'object' && data !== null && 'maybeSent' in data

export function createMailActions(set: SetState, get: Get): MailActions {
  const mail = (): MailState => get().mail
  const patch = (change: Partial<MailState> | ((m: MailState) => Partial<MailState>)): void =>
    set((s) => ({
      mail: { ...s.mail, ...(typeof change === 'function' ? change(s.mail) : change) },
    }))

  /** Changes that the core has not confirmed yet; a list read meanwhile must not undo them. */
  const marking = new Map<string, Partial<MailMessage>>()
  const moving = new Set<string>()
  /** Only the newest answer for a list counts. */
  const asked = new Map<string, number>()
  const opening = new Map<string, Promise<MailBody | null>>()
  const jobs = new Set<string>()
  /** Web mailboxes whose page told a number since Atrium started. */
  const counted = new Set<string>()
  let settle: ReturnType<typeof setTimeout> | undefined
  let preload: ReturnType<typeof setTimeout> | undefined
  const touched = new Set<string>()

  const overlaid = (m: MailMessage): MailMessage => {
    const change = marking.get(m.id)
    return change ? { ...m, ...change } : m
  }

  /** The same object when nothing changed, so its row does not render again. */
  function adopted(known: MailState['messages'], list: readonly MailMessage[]) {
    let out = known
    for (const raw of list) {
      const m = overlaid(raw)
      const old = known[m.id]
      if (
        old &&
        old.unread === m.unread &&
        old.starred === m.starred &&
        old.answered === m.answered &&
        old.folder_id === m.folder_id &&
        old.returned_at === m.returned_at &&
        old.snippet === m.snippet
      )
        continue
      if (out === known) out = { ...known }
      out[m.id] = m
    }
    return out
  }

  /** Forgets lists that were not looked at for a while, and the messages only they had. */
  function trimmed(m: MailState): Partial<MailState> {
    const keys = Object.keys(m.lists)
    if (keys.length <= MAX_LISTS) return {}
    const current = viewKey(m.view)
    const drop = new Set(
      keys.filter((k) => k !== current && k !== m.showing).slice(0, keys.length - MAX_LISTS + 6),
    )
    const lists = Object.fromEntries(Object.entries(m.lists).filter(([k]) => !drop.has(k)))
    const used = new Set(Object.values(lists).flatMap((l) => l.ids))
    if (m.openId) used.add(m.openId)
    const messages = Object.fromEntries(Object.entries(m.messages).filter(([id]) => used.has(id)))
    return { lists, messages }
  }

  const listOf = (m: MailState, key: string): MailList =>
    m.lists[key] ?? {
      ids: NONE,
      more: false,
      status: 'loading',
      loadingMore: false,
      complete: false,
    }

  function putPage(key: string, page: MailPage, limit: number): void {
    patch((m) => {
      const fresh = page.messages.filter((x) => !moving.has(x.id))
      const messages = adopted(m.messages, fresh)
      const old = listOf(m, key)
      const ids = mergePage(
        old.ids.filter((id) => !moving.has(id)),
        fresh,
        page.more,
        messages,
        key === m.showing ? m.openId : null,
      )
      const same = ids.length === old.ids.length && ids.every((id, i) => id === old.ids[i])
      // Pages below the one that was read keep their own "more".
      const more = old.ids.length > limit ? old.more || page.more : page.more
      const next: MailState = {
        ...m,
        messages,
        lists: { ...m.lists, [key]: { ...old, ids: same ? old.ids : ids, more, status: 'ready' } },
        showing: key === viewKey(m.view) ? key : m.showing,
      }
      return { ...next, ...trimmed(next) }
    })
  }

  async function read(view: MailView): Promise<void> {
    const key = viewKey(view)
    const turn = (asked.get(key) ?? 0) + 1
    asked.set(key, turn)
    const have = mail().lists[key]
    const limit = Math.min(MAX_PAGE, Math.max(PAGE, have?.ids.length ?? 0))
    if (!have) patch((m) => ({ lists: { ...m.lists, [key]: listOf(m, key) } }))
    try {
      const page = await getClient().mail.list({ ...viewQuery(view), limit })
      if (asked.get(key) === turn) putPage(key, page, limit)
    } catch {
      if (asked.get(key) !== turn) return
      patch((m) => {
        const list = listOf(m, key)
        // What is on screen is still right; only an empty list has to say that it failed.
        const status = list.ids.length > 0 ? 'ready' : 'error'
        return { lists: { ...m.lists, [key]: { ...list, status } }, showing: viewKey(m.view) }
      })
    }
  }

  const isWeb = (place: MailPlace): boolean =>
    !!place.mailbox && mail().boxes.find((b) => b.id === place.mailbox)?.kind === 'web'

  /** Asks the servers for news. What they have comes back as events. */
  function refresh(place: MailPlace): void {
    if (isWeb(place) || !mail().boxes.some((b) => b.kind === 'imap')) return
    getClient()
      .mail.refresh(viewQuery({ ...place, filter: 'all', search: '' }))
      .catch(() => undefined)
  }

  function show(view: MailView): void {
    const key = viewKey(view)
    patch({
      view,
      showing: key,
      server: null,
      openId: null,
      cursorId: null,
      selected: NONE,
    })
    if (!isWeb(view)) void read(view)
  }

  /** Several changes often come together; the list on screen is read once for all of them. */
  function changed(mailbox: string): void {
    touched.add(mailbox)
    settle ??= setTimeout(() => {
      settle = undefined
      const boxes = [...touched]
      touched.clear()
      const { view, folders } = mail()
      if (!isWeb(view) && (!view.mailbox || boxes.includes(view.mailbox))) void read(view)
      for (const id of boxes) if (folders[id]) void get().loadMailFolders(id)
    }, SETTLE_MS)
  }

  const mayNotify = (): boolean => {
    const { prefs, soloKey } = get()
    return !soloKey && prefs.notifications && !isQuiet(prefs, Date.now()) && !document.hasFocus()
  }

  function notify(title: string, body: string, link: string): void {
    playSound(get().prefs.sound)
    window.atrium?.notify({ title, body, chatId: link })
  }

  function notifyNew(mailboxId: string, list: MailMessage[]): void {
    const box = mail().boxes.find((b) => b.id === mailboxId)
    const first = list.at(-1)
    if (!first || !mayNotify()) return
    const preview = get().prefs.notificationPreview
    const several = mail().boxes.length > 1 && box
    if (list.length === 1) {
      const who = personName(first.from)
      notify(
        several ? `${who} · ${box.name}` : who,
        preview ? first.subject || first.snippet || 'No subject' : 'New mail',
        `mail:${first.id}`,
      )
      return
    }
    const senders = [...new Set(list.map((m) => personName(m.from)))].slice(0, 4).join(', ')
    notify(
      several ? `${list.length} new mails · ${box.name}` : `${list.length} new mails`,
      preview ? senders : 'New mail',
      `mailbox:${mailboxId}`,
    )
  }

  /** The page of a web mailbox is in this window, so this window does the work there. */
  async function runJob(job: MailWebJob, late: boolean): Promise<void> {
    // An event can come twice, and a mail must never go out twice.
    if (jobs.has(job.id)) return
    jobs.add(job.id)
    const run = window.atrium?.mailWebRun
    const answer = late
      ? { error: LATE_JOB }
      : !run
        ? { error: 'This version of Atrium cannot work in web mailboxes.' }
        : await run(job).then(
            (data) =>
              isDoubt(data) ? { error: data.error, maybe_sent: true } : { data: data ?? null },
            (e: unknown) => ({ error: reason(e, 'The page did not do what was asked.') }),
          )
    await getClient()
      .mail.finishJob(job.id, answer)
      .catch(() => undefined)
  }

  function dropBox(id: string): void {
    patch((m) => {
      const gone = (messageId: string): boolean => m.messages[messageId]?.mailbox_id === id
      const lists = Object.fromEntries(
        Object.entries(m.lists)
          .filter(([key]) => !key.startsWith(`${id}\n`))
          .map(([key, l]) => [key, { ...l, ids: l.ids.filter((x) => !gone(x)) }]),
      )
      return {
        boxes: m.boxes.filter((b) => b.id !== id),
        folders: omit(m.folders, id),
        web: omit(m.web, id),
        lists,
        openId: m.openId && gone(m.openId) ? null : m.openId,
        messages: Object.fromEntries(
          Object.entries(m.messages).filter(([, x]) => x.mailbox_id !== id),
        ),
        bodies: Object.fromEntries(Object.entries(m.bodies).filter(([, x]) => x.mailbox_id !== id)),
      }
    })
    if (mail().view.mailbox === id) show({ ...ALL_INBOXES, filter: 'all', search: '' })
  }

  const putBox = (box: Mailbox): void =>
    patch((m) => ({ boxes: sortBoxes([...m.boxes.filter((b) => b.id !== box.id), box]) }))

  /** The message below the ones that go away, or else the one above. */
  function neighbour(ids: ReadonlySet<string>): string | null {
    const m = mail()
    const list = listOf(m, m.showing).ids
    const at = list.findIndex((id) => ids.has(id))
    return (
      list.slice(at + 1).find((id) => !ids.has(id)) ??
      list.slice(0, Math.max(0, at)).findLast((id) => !ids.has(id)) ??
      null
    )
  }

  /** Puts mail back where it was. A server gives moved mail a new id, so look for it there first. */
  async function moveBack(
    messages: MailMessage[],
    to: { role: MailRole } | { folder: MailFolder },
  ): Promise<void> {
    const client = getClient().mail
    for (const [boxId, list] of groupBy(messages, (m) => m.mailbox_id)) {
      const folder =
        'folder' in to ? to.folder : (await client.folders(boxId)).find((f) => f.role === to.role)
      if (!folder) throw new Error('That folder is not there any more')
      await client.refresh({ folder: folder.id })
      const oldest = Math.min(...list.map((m) => m.date))
      const there: MailMessage[] = []
      for (let last: MailMessage | undefined, more = true; more && there.length < 2000;) {
        const page: MailPage = await client.list({
          folder: folder.id,
          limit: MAX_PAGE,
          before: last?.date,
          before_id: last?.id,
        })
        there.push(...page.messages)
        last = page.messages.at(-1)
        more = page.more && !!last && last.date >= oldest
      }
      const found = list.flatMap((m) => {
        const now = there.find((t) => sameMail(t, m))
        return now ? [{ id: now.id, home: m.folder_id }] : []
      })
      if (found.length < list.length) throw new Error('Some of it could not be found any more')
      for (const [home, group] of groupBy(found, (f) => f.home)) {
        await client.move(
          group.map((g) => g.id),
          { folder_id: home },
        )
      }
      changed(boxId)
    }
  }

  function setDrafts(drafts: readonly MailDraft[], now = false): void {
    patch({ drafts })
    saveMailDrafts(drafts, now)
  }

  return {
    async loadMail() {
      // The browser version reaches the chats of a computer, not its mail.
      if (get().soloKey || isWebVersion) return
      let boxes: Mailbox[]
      try {
        boxes = await getClient().mail.mailboxes()
      } catch {
        return // A core without mail; the chats work as always.
      }
      patch({ boxes: sortBoxes(boxes), loaded: true })
      const { view, folders } = mail()
      if (view.mailbox && !boxes.some((b) => b.id === view.mailbox)) {
        show({ ...ALL_INBOXES, filter: 'all', search: '' })
      } else if (!isWeb(view) && boxes.some((b) => b.kind === 'imap')) void read(view)
      for (const id of Object.keys(folders)) void get().loadMailFolders(id)
    },

    mailEvent(event, late = false) {
      if (get().soloKey) return
      switch (event.type) {
        case 'mail.mailbox':
          putBox(event.data as Mailbox)
          break
        case 'mail.removed':
          dropBox((event.data as { id: string }).id)
          break
        case 'mail.changed':
          changed((event.data as { mailbox_id: string }).mailbox_id)
          break
        case 'mail.new': {
          const data = event.data as {
            mailbox_id: string
            notify: boolean
            messages: MailMessage[] | null
          }
          if (data.notify) notifyNew(data.mailbox_id, data.messages ?? [])
          break
        }
        case 'mail.job':
          void runJob(event.data as MailWebJob, late)
          break
      }
    },

    openMail(place) {
      if (get().soloKey) return // A window for one chat has no other screens.
      get().setView('mail')
      const { view } = mail()
      if (place && (place.mailbox !== view.mailbox || place.folder !== view.folder || view.search))
        show({ ...place, filter: 'all', search: '' })
      else if (!isWeb(view)) void read(view)
      if (place?.mailbox && !isWeb(place)) void get().loadMailFolders(place.mailbox)
      refresh(mail().view)
    },

    openMailLink(link) {
      const [kind, id = ''] = [link.slice(0, link.indexOf(':')), link.slice(link.indexOf(':') + 1)]
      if (kind === 'mailbox') return get().openMail({ mailbox: id, folder: null })
      get().openMail(mail().view.search || mail().view.mailbox ? ALL_INBOXES : undefined)
      get().openMessageMail(id)
    },

    setMailFilter(filter) {
      const { view } = mail()
      if (filter !== view.filter) show({ ...view, filter })
    },

    setMailSearch(text) {
      const { view, showing } = mail()
      const next = { ...view, search: text }
      if (viewKey(next) === viewKey(view)) return patch({ view: next })
      const known = mail().lists[viewKey(next)] !== undefined
      patch({
        view: next,
        showing: known ? viewKey(next) : showing,
        server: null,
        cursorId: null,
        selected: NONE,
      })
      void read(next)
    },

    async loadMailList() {
      const { view } = mail()
      if (isWeb(view)) return
      refresh(view)
      await read(view)
    },

    async loadMoreMail() {
      const { view } = mail()
      const key = viewKey(view)
      const list = mail().lists[key]
      if (!list || list.loadingMore || list.status !== 'ready') return
      if (!list.more && (list.complete || view.search.trim())) return
      const put = (change: Partial<MailList>): void =>
        patch((m) => ({ lists: { ...m.lists, [key]: { ...listOf(m, key), ...change } } }))
      put({ loadingMore: true })
      const client = getClient().mail
      try {
        let more = list.more
        // With a filter a batch from the server can hold nothing that fits, so try a few.
        for (let tries = 0; tries < 4; tries += 1) {
          if (!more) {
            const { added } = await client.older(viewQuery({ ...view, filter: 'all' }))
            if (added === 0) {
              put({ complete: true })
              break
            }
          }
          const lastId = listOf(mail(), key).ids.at(-1)
          const last = lastId ? mail().messages[lastId] : undefined
          const page = await client.list({
            ...viewQuery(view),
            limit: PAGE,
            before: last?.date,
            before_id: last?.id,
          })
          patch((m) => {
            const had = listOf(m, key)
            const ids = new Set(had.ids)
            const fresh = page.messages.filter((x) => !ids.has(x.id) && !moving.has(x.id))
            return {
              messages: adopted(m.messages, fresh),
              lists: {
                ...m.lists,
                [key]: { ...had, ids: [...had.ids, ...fresh.map((x) => x.id)], more: page.more },
              },
            }
          })
          if (page.messages.length > 0) break
          more = page.more
        }
      } catch (error) {
        get().showToast(reason(error, 'Could not get older mail'), { tone: 'error' })
      } finally {
        put({ loadingMore: false })
      }
    },

    async searchMailServers() {
      const { view } = mail()
      const key = viewKey(view)
      if (!view.search.trim() || mail().server?.busy) return
      patch({ server: { key, busy: true } })
      try {
        const page = await getClient().mail.search({ ...viewQuery(view), limit: MAX_PAGE })
        putPage(key, page, MAX_PAGE)
        if (mail().server?.key === key) patch({ server: { key, busy: false } })
      } catch (error) {
        if (mail().server?.key === key) patch({ server: null })
        get().showToast(reason(error, 'The mail server could not search'), { tone: 'error' })
      }
    },

    async loadMailFolders(mailbox) {
      const folders = await getClient()
        .mail.folders(mailbox)
        .catch(() => null)
      if (folders) patch((m) => ({ folders: { ...m.folders, [mailbox]: folders } }))
    },

    openMessageMail(id) {
      const m = mail()
      if (m.composing) get().closeComposer()
      patch({ openId: id, cursorId: id, selected: NONE })
      void get()
        .loadMailBody(id)
        .then((body) => {
          if (body && mail().openId === id && mail().messages[id]?.unread)
            void get().markMail([id], { unread: false })
        })
      clearTimeout(preload)
      preload = setTimeout(() => {
        const list = listOf(mail(), mail().showing).ids
        const next = list[list.indexOf(id) + 1]
        if (mail().openId === id && next) void get().loadMailBody(next)
      }, 150)
    },

    closeMessageMail: () => patch({ openId: null }),

    loadMailBody(id) {
      const have = mail().bodies[id]
      if (have) return Promise.resolve(have)
      const running = opening.get(id)
      if (running) return running
      const job = getClient()
        .mail.get(id)
        .then(
          (body) => {
            patch((m) => {
              const keep = Object.entries(m.bodies)
              const old = keep.slice(0, Math.max(0, keep.length - MAX_BODIES + 1))
              const bodies = { ...m.bodies, [id]: body }
              for (const [key] of old) if (key !== m.openId) delete bodies[key]
              return {
                bodies,
                // A message from a notification may not be in any list yet.
                messages: adopted(m.messages, [body]),
                problems: omit(m.problems, id),
              }
            })
            return body
          },
          (error: unknown) => {
            const text = reason(error, 'This mail could not be opened')
            patch((m) => ({ problems: { ...m.problems, [id]: text } }))
            return null
          },
        )
        .finally(() => opening.delete(id))
      opening.set(id, job)
      return job
    },

    moveMailCursor(delta) {
      const m = mail()
      const { ids, more } = listOf(m, m.showing)
      if (ids.length === 0) return
      const at = ids.indexOf(m.cursorId ?? m.openId ?? '')
      const next = at < 0 ? 0 : Math.min(ids.length - 1, Math.max(0, at + delta))
      const id = ids[next]
      if (!id) return
      if (more && next > ids.length - 10) void get().loadMoreMail()
      // With a mail open the keys go from mail to mail; otherwise only the mark moves.
      if (m.openId && !m.composing) {
        if (id !== m.openId) get().openMessageMail(id)
      } else patch({ cursorId: id })
    },

    selectMail(id, range) {
      patch((m) => {
        const from = m.cursorId ?? m.openId
        const { ids } = listOf(m, m.showing)
        if (range && from) {
          const [a, b] = [ids.indexOf(from), ids.indexOf(id)]
          if (a >= 0 && b >= 0)
            return { cursorId: from, selected: ids.slice(Math.min(a, b), Math.max(a, b) + 1) }
        }
        return {
          cursorId: id,
          selected: m.selected.includes(id)
            ? m.selected.filter((x) => x !== id)
            : [...m.selected, id],
        }
      })
    },

    clearMailSelection: () => patch({ selected: NONE }),

    async markMail(all, change) {
      const keys = Object.keys(change) as (keyof typeof change)[]
      const ids = all.filter((id) => {
        const m = mail().messages[id]
        return m && keys.some((k) => m[k] !== change[k])
      })
      if (ids.length === 0) return
      for (const id of ids) marking.set(id, { ...marking.get(id), ...change })
      patch((m) => {
        const messages = { ...m.messages }
        for (const id of ids) {
          const old = messages[id]
          if (old) messages[id] = { ...old, ...change }
        }
        return { messages }
      })
      let problem: unknown = null
      for (let i = 0; i < ids.length && !problem; i += MAX_BULK) {
        await getClient()
          .mail.mark(ids.slice(i, i + MAX_BULK), change)
          .catch((e: unknown) => (problem = e ?? new Error('')))
      }
      for (const id of ids) {
        const own = marking.get(id)
        if (own && keys.every((k) => own[k] === change[k])) marking.delete(id)
      }
      if (!problem) return
      get().showToast(reason(problem, 'That did not work'), { tone: 'error' })
      await read(mail().view)
      // The open one may be outside the list.
      patch((m) => {
        const messages = { ...m.messages }
        for (const id of ids) {
          const now = messages[id]
          const body = m.bodies[id]
          if (now && body && !listOf(m, m.showing).ids.includes(id))
            messages[id] = { ...now, unread: body.unread, starred: body.starred }
        }
        return { messages }
      })
    },

    async moveMail(all, to) {
      const start = mail()
      const role = 'role' in to ? to.role : to.folder.role
      const inTarget = (m: MailMessage): boolean =>
        'folder' in to
          ? m.folder_id === to.folder.id
          : start.folders[m.mailbox_id]?.find((f) => f.id === m.folder_id)?.role === to.role
      const list = all.flatMap((id) => {
        const m = start.messages[id]
        return m && !inTarget(m) ? [m] : []
      })
      if (list.length === 0) return
      const ids = new Set(list.map((m) => m.id))
      const next = neighbour(ids)
      const wasOpen = !!start.openId && ids.has(start.openId)
      for (const id of ids) moving.add(id)
      patch((m) => ({
        lists: Object.fromEntries(
          Object.entries(m.lists).map(([key, l]) =>
            l.ids.some((id) => ids.has(id))
              ? [key, { ...l, ids: l.ids.filter((id) => !ids.has(id)) }]
              : [key, l],
          ),
        ),
        selected: NONE,
        cursorId: next,
        openId: wasOpen ? null : m.openId,
      }))
      if (wasOpen && next && !start.composing) get().openMessageMail(next)

      const work = (async () => {
        const target = 'role' in to ? { role: to.role } : { folder_id: to.folder.id }
        const every = [...ids]
        for (let i = 0; i < every.length; i += MAX_BULK)
          await getClient().mail.move(every.slice(i, i + MAX_BULK), target)
      })()
      const [one, many] = role ? DONE[role] : DONE.sent
      get().showToast(list.length === 1 ? one : many(list.length), {
        undo: () =>
          void work
            .then(() => moveBack(list, to))
            .then(() => get().showToast('Put back'))
            .catch((e: unknown) =>
              get().showToast(reason(e, 'Could not put it back'), { tone: 'error' }),
            ),
      })
      try {
        await work
      } catch (error) {
        get().showToast(reason(error, 'That did not work'), { tone: 'error' })
        for (const id of ids) moving.delete(id)
        await read(mail().view)
        return
      }
      for (const id of ids) moving.delete(id)
      // In a search the mail can still be there, in its new place.
      if (mail().view.search.trim()) void read(mail().view)
    },

    async patchMailbox(id, change) {
      const before = mail().boxes
      if (change.position !== undefined) {
        const box = before.find((b) => b.id === id)
        const rest = before.filter((b) => b.id !== id)
        if (box) rest.splice(change.position, 0, box)
        patch({ boxes: rest.map((b, i) => ({ ...b, position: i + 1 })) })
      }
      try {
        putBox(await getClient().mail.change(id, change))
      } catch (error) {
        patch({ boxes: before })
        throw error
      }
    },

    mailboxAdded: (box) => putBox(box),

    setMailWeb(change) {
      const webSettings = { ...mail().webSettings, ...change }
      patch({ webSettings })
      saveMailWeb(webSettings)
    },

    mailWebState(state) {
      patch((m) => ({ web: { ...m.web, [state.id]: state } }))
      const box = mail().boxes.find((b) => b.id === state.id)
      if (!box || state.unread === null) return
      const known = counted.has(box.id) || box.unread > 0
      counted.add(box.id)
      if (state.unread === box.unread) return
      const { unread } = state
      // The first number after signing in is all that was there, not news.
      if (unread > box.unread && known && box.notify && mayNotify()) {
        const fresh = unread - box.unread
        notify(box.name, fresh === 1 ? '1 new mail' : `${fresh} new mails`, `mailbox:${box.id}`)
      }
      putBox({ ...box, unread })
      getClient()
        .mail.setUnread(box.id, unread)
        .catch(() => undefined)
    },

    startMail(fields) {
      if (get().soloKey) return null
      const { boxes, view, drafts, composing } = mail()
      const senders = boxes.filter((b) => b.kind === 'imap')
      const from =
        senders.find((b) => b.id === fields.mailboxId) ??
        senders.find((b) => b.id === view.mailbox) ??
        senders.find((b) => b.id === drafts.at(-1)?.mailboxId) ??
        senders[0]
      if (!from) {
        get().showToast(
          boxes.length > 0
            ? 'In a web mailbox you write in its own page. Add a Gmail or IMAP mailbox to write here.'
            : 'Add a mailbox first',
          { action: { label: 'Add mailbox', run: () => get().openDialog({ type: 'mail-add' }) } },
        )
        return null
      }
      const draft: MailDraft = {
        to: [],
        cc: [],
        bcc: [],
        subject: '',
        text: '',
        files: [],
        ...fields,
        id: newTxnId(),
        mailboxId: from.id,
        state: 'writing',
        start: '',
        at: Date.now(),
      }
      draft.start = draftText(draft)
      if (composing) get().closeComposer()
      setDrafts([...mail().drafts, draft])
      if (draft.files.length > 0) void saveMailFiles(draft.id, draft.files)
      if (get().view !== 'mail') get().openMail()
      patch({ composing: draft.id })
      return draft.id
    },

    resumeMail(id) {
      if (mail().composing && mail().composing !== id) get().closeComposer()
      if (get().view !== 'mail') get().openMail()
      patch({ composing: id })
    },

    patchDraft(id, change) {
      const now = change.state !== undefined
      setDrafts(
        mail().drafts.map((d) => (d.id === id ? { ...d, at: Date.now(), ...change } : d)),
        now,
      )
      if (change.files) void saveMailFiles(id, change.files)
    },

    dropDraft(id) {
      if (mail().composing === id) patch({ composing: null })
      setDrafts(
        mail().drafts.filter((d) => d.id !== id),
        true,
      )
      void saveMailFiles(id, [])
    },

    closeComposer() {
      const id = mail().composing
      const draft = mail().drafts.find((d) => d.id === id)
      if (draft && isUntouched(draft)) get().dropDraft(draft.id)
      else patch({ composing: null })
    },
  }
}
