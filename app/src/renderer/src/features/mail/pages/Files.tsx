import {
  Archive,
  CalendarDays,
  Download,
  File as FileIcon,
  FileText,
  Film,
  Image as ImageIcon,
  Music,
  Presentation,
  Search,
  Sheet,
  type LucideIcon,
} from 'lucide-react'
import { memo, useEffect, useRef, useState } from 'react'
import { getClient } from '@/api/session'
import type { MailFile, MailFileKind, MailFileQuery } from '@/api/mail'
import { useNow } from '@/hooks/useNow'
import { personName } from '@/lib/mail'
import { formatFileSize, formatRelative } from '@/lib/time'
import { useStore } from '@/store'
import { errorMessage } from '../../dialogs/kit'
import { MAX_PREVIEW, openMailFile, PREVIEW, saveMailFile } from '../openFile'
import { Line, LineTool, Page, PageState, useMailData } from './kit'

const KINDS: { kind: MailFileKind; label: string }[] = [
  { kind: 'pdf', label: 'PDF' },
  { kind: 'image', label: 'Pictures' },
  { kind: 'document', label: 'Documents' },
  { kind: 'spreadsheet', label: 'Spreadsheets' },
  { kind: 'presentation', label: 'Presentations' },
  { kind: 'archive', label: 'Zip files' },
  { kind: 'audio', label: 'Audio' },
  { kind: 'video', label: 'Video' },
  { kind: 'calendar', label: 'Calendar' },
]

const ICONS: Record<MailFileKind, LucideIcon> = {
  pdf: FileText,
  image: ImageIcon,
  document: FileText,
  spreadsheet: Sheet,
  presentation: Presentation,
  archive: Archive,
  audio: Music,
  video: Film,
  calendar: CalendarDays,
  other: FileIcon,
}

const PAGE = 60
const SEARCH_MS = 150

export default function Files() {
  const [q, setQ] = useState('')
  const [kind, setKind] = useState<MailFileKind | null>(null)
  const [mailbox, setMailbox] = useState('')
  const boxes = useStore((s) => s.mail.boxes)
  const imap = boxes.filter((b) => b.kind === 'imap')
  // The search waits for the end of a word, the rest is asked for at once.
  const [asked, setAsked] = useState('')
  useEffect(() => {
    const timer = setTimeout(() => setAsked(q.trim()), q.trim() ? SEARCH_MS : 0)
    return () => clearTimeout(timer)
  }, [q])
  const query: MailFileQuery = {
    q: asked || undefined,
    kind: kind ?? undefined,
    mailbox: mailbox || undefined,
    limit: PAGE,
  }
  const key = JSON.stringify(query)
  const found = useMailData(() => getClient().mail.files(query), key)
  const { more, files, busy, next } = usePages(found.data, query, key)

  return (
    <Page title="Files" sub="Every file in your mail, over all mailboxes on this computer.">
      <div className="mail-files-bar">
        <div className="inbox-search mail-search">
          <Search size={15} aria-hidden="true" />
          <input
            data-mail-search
            type="text"
            value={q}
            placeholder="Search by name, subject or sender"
            aria-label="Search files"
            spellCheck={false}
            autoComplete="off"
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== 'Escape') return
              e.stopPropagation()
              if (q) setQ('')
              else e.currentTarget.blur()
            }}
          />
        </div>
        {imap.length > 1 && (
          <select
            className="input select"
            aria-label="Mailbox"
            value={mailbox}
            onChange={(e) => setMailbox(e.target.value)}
          >
            <option value="">All mailboxes</option>
            {imap.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        )}
      </div>
      <div className="mail-kinds" role="group" aria-label="Kind of file">
        <button aria-pressed={!kind} onClick={() => setKind(null)}>
          Everything
        </button>
        {KINDS.map((k) => (
          <button
            key={k.kind}
            aria-pressed={kind === k.kind}
            onClick={() => setKind(kind === k.kind ? null : k.kind)}
          >
            {k.label}
          </button>
        ))}
      </div>
      <PageState from={found} />
      {found.data && files.length === 0 && (
        <div className="empty">
          <h2>No files found</h2>
          <p>Files in older mail that is only on the server are not in this list.</p>
        </div>
      )}
      <ul className="mail-lines">
        {files.map((f) => (
          <FileLine key={`${f.message_id} ${f.part}`} f={f} />
        ))}
      </ul>
      {more && (
        <div className="mail-end">
          <button className="btn" disabled={busy} onClick={next}>
            {busy ? 'Loading…' : 'Show more'}
          </button>
        </div>
      )}
    </Page>
  )
}

interface Found {
  files: MailFile[]
  more: boolean
}

/** The first page, and what was asked for after it. */
function usePages(first: Found | null, query: MailFileQuery, key: string) {
  const [rest, setRest] = useState<Found & { of: Found | null }>({
    files: [],
    more: false,
    of: null,
  })
  const [busy, setBusy] = useState(false)
  const now = useRef(key)
  useEffect(() => {
    now.current = key
  })
  const own = rest.of === first
  const files = [...(first?.files ?? []), ...(own ? rest.files : [])]
  const next = (): void => {
    const last = files.at(-1)
    if (!last || busy) return
    setBusy(true)
    getClient()
      .mail.files({ ...query, before: last.date, before_id: last.message_id })
      .then(
        (page) => {
          if (now.current !== key) return
          setRest((r) => ({
            of: first,
            files: r.of === first ? [...r.files, ...page.files] : page.files,
            more: page.more,
          }))
        },
        (e: unknown) => useStore.getState().showToast(errorMessage(e), { tone: 'error' }),
      )
      .finally(() => setBusy(false))
  }
  return { files, more: own ? rest.more : !!first?.more, busy, next }
}

const FileLine = memo(function FileLine({ f }: { f: MailFile }) {
  const now = useNow()
  const [broken, setBroken] = useState(false)
  const Icon = ICONS[f.kind] ?? FileIcon
  const picture = PREVIEW.test(f.type)
  const name = f.name || 'File'
  return (
    <Line
      mark={
        picture && f.size <= MAX_PREVIEW && !broken ? (
          <img
            className="mail-thumb"
            src={getClient().mail.fileUrl(f.message_id, f.part)}
            alt=""
            loading="lazy"
            draggable={false}
            onError={() => setBroken(true)}
          />
        ) : (
          <span className="mail-mark" aria-hidden="true">
            <Icon size={17} />
          </span>
        )
      }
      title={name}
      sub={`${formatFileSize(f.size)} · ${personName(f.from)} · ${f.subject || 'No subject'}`}
      time={formatRelative(f.date, now)}
      box={f.mailbox_id}
      onOpen={() => void openMailFile(f.message_id, f)}
    >
      <button
        type="button"
        className="btn quiet"
        aria-label={`Open the mail with ${name}`}
        onClick={() => useStore.getState().openMessageMail(f.message_id)}
      >
        Open mail
      </button>
      <LineTool
        icon={Download}
        label={`Download ${name}`}
        onClick={() => void saveMailFile(f.message_id, f)}
      />
    </Line>
  )
})
