/** The mail part of the core API. Times are Unix milliseconds. */

export type MailProvider =
  'gmail' | 'imap' | 'outlook' | 'outlook-live' | 'gmail-web' | 'owa' | (string & {})

export interface MailServer {
  host: string
  port: number
  security: 'tls' | 'starttls' | 'none'
}

export interface Mailbox {
  id: string
  /** imap: the core reads and sends. web: the page of the provider, in the app. */
  kind: 'imap' | 'web'
  provider: MailProvider
  name: string
  email: string
  color?: string
  position: number
  username?: string
  imap?: MailServer
  smtp?: MailServer
  url?: string
  /** The web mailbox whose sign-in this one uses: a shared mailbox. */
  session_of?: string
  notify: boolean
  state: 'connecting' | 'connected' | 'needs_password' | 'offline' | 'web'
  error?: string
  unread: number
  secret_in?: 'keychain' | 'file'
}

export interface NewMailbox {
  provider: MailProvider
  email: string
  name?: string
  username?: string
  password?: string
  imap?: MailServer
  smtp?: MailServer
  url?: string
  session_of?: string
}

export interface MailboxPatch {
  name?: string
  color?: string
  /** The place in the list, from 0. */
  position?: number
  notify?: boolean
  password?: string
}

export type MailRole = 'inbox' | 'sent' | 'drafts' | 'archive' | 'junk' | 'trash'

export interface MailFolder {
  id: string
  mailbox_id: string
  name: string
  role?: MailRole
  unread: number
  total: number
}

export interface MailAddress {
  name?: string
  email: string
}

export interface MailAttachment {
  part: string
  name: string
  type: string
  size: number
  inline?: boolean
}

export interface MailMessage {
  id: string
  mailbox_id: string
  folder_id: string
  subject: string
  from: MailAddress
  to?: MailAddress[]
  cc?: MailAddress[]
  reply_to?: MailAddress[]
  date: number
  snippet: string
  unread: boolean
  starred: boolean
  answered?: boolean
  has_files: boolean
  /** When it came back to the inbox after it was put off; its place in the list follows that. */
  returned_at?: number
}

/** A message with its text. */
export interface MailBody extends MailMessage {
  text?: string
  has_html?: boolean
  attachments?: MailAttachment[]
  /** The HTML has pictures from the internet, which tell the sender that the mail was opened. */
  remote_images: boolean
}

export interface MailPage {
  messages: MailMessage[]
  more: boolean
}

export interface MailQuery {
  mailbox?: string
  folder?: string
  role?: MailRole
  q?: string
  unread?: 1
  starred?: 1
  before?: number
  before_id?: string
  limit?: number
}

export interface MailGuess {
  provider: MailProvider
  imap?: MailServer
  smtp?: MailServer
}

export interface OutgoingMail {
  mailbox_id: string
  to: MailAddress[]
  cc: MailAddress[]
  bcc: MailAddress[]
  subject: string
  text: string
  /** The message this answers. */
  reply_to_id?: string
  /** The message whose files go along. */
  forward_id?: string
  /** `data` is base64. */
  files?: { name: string; type: string; data: string }[]
}

type Query = Record<string, string | number | undefined>

interface Http {
  get<T>(path: string, query?: Query): Promise<T>
  post<T>(path: string, body?: unknown): Promise<T>
  put<T>(path: string, body?: unknown): Promise<T>
  patch<T>(path: string, body: unknown): Promise<T>
  del(path: string): Promise<void>
  /** POST with everything in the address, as the list routes take it. */
  postQuery<T>(path: string, query: Query): Promise<T>
  blob(path: string): Promise<Blob>
  /** The full address with the token that only opens media. */
  mediaUrl(path: string, query?: Query): string
}

const enc = encodeURIComponent

export function mailClient(http: Http) {
  const { get, post, put, patch, del, postQuery } = http
  const box = (id: string, rest = ''): string => `/v1/mail/mailboxes/${enc(id)}${rest}`
  const message = (id: string, rest = ''): string => `/v1/mail/messages/${enc(id)}${rest}`
  const file = (id: string, part: string): string => message(id, `/files/${enc(part)}`)
  return {
    mailboxes: () => get<Mailbox[]>('/v1/mail/mailboxes'),
    /** Signs in first for an IMAP mailbox, so this can take a while. */
    add: (body: NewMailbox) => post<Mailbox>('/v1/mail/mailboxes', body),
    change: (id: string, body: MailboxPatch) => patch<Mailbox>(box(id), body),
    remove: (id: string) => del(box(id)),
    reconnect: (id: string) => post<Mailbox>(box(id, '/reconnect')),
    /** What the page of a web mailbox shows. */
    setUnread: (id: string, unread: number) => put<Mailbox>(box(id, '/unread'), { unread }),
    folders: (id: string) => get<MailFolder[]>(box(id, '/folders')),
    guess: (email: string) => get<MailGuess>('/v1/mail/guess', { email }),

    /** From this computer; never waits for a server. */
    list: (query: MailQuery) => get<MailPage>('/v1/mail/messages', { ...query }),
    /** Gets what is new from the servers; changes arrive as events. */
    refresh: (query: MailQuery) => postQuery<void>('/v1/mail/refresh', { ...query }),
    older: (query: MailQuery) => postQuery<{ added: number }>('/v1/mail/older', { ...query }),
    /** Lets the servers search too, then gives the same as `list`. */
    search: (query: MailQuery) => postQuery<MailPage>('/v1/mail/search', { ...query }),
    get: (id: string) => get<MailBody>(message(id)),
    /** The cleaned HTML of a mail, for a frame. */
    frameUrl: (id: string, images: boolean) =>
      http.mediaUrl(message(id, '/frame'), images ? { images: 1 } : undefined),
    fileUrl: (id: string, part: string) => http.mediaUrl(file(id, part)),
    file: (id: string, part: string) => http.blob(file(id, part)),
    mark: (ids: string[], change: { unread?: boolean; starred?: boolean }) =>
      post<void>('/v1/mail/mark', { ids, ...change }),
    move: (ids: string[], to: { role?: MailRole; folder_id?: string }) =>
      post<void>('/v1/mail/move', { ids, ...to }),
    send: (mail: OutgoingMail) => post<void>('/v1/mail/send', mail),
    saveDraft: (mail: OutgoingMail) => post<void>('/v1/mail/drafts', mail),
    finishJob: (id: string, answer: { data: unknown } | { error: string; maybe_sent?: boolean }) =>
      post<void>(`/v1/mail/jobs/${enc(id)}`, answer),
  }
}
