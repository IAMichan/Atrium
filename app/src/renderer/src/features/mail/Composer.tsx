import { File as FileIcon, Paperclip, Send, Trash2, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useFileDrop } from '@/hooks/useFileDrop'
import { hasMod } from '@/lib/keys'
import { addPeople, mailPeople, parseAddresses } from '@/lib/mail'
import { isUntouched, type MailDraft } from '@/lib/mailDrafts'
import { td } from '@/lib/i18n'
import { formatFileSize } from '@/lib/time'
import { getClient } from '@/api/session'
import type { MailAddress, MailMessage } from '@/api/mail'
import { useStore } from '@/store'
import { ErrorLine, errorMessage } from '../dialogs/kit'
import { AddressField } from './AddressField'
import { MAX_FILES_SIZE, saveToServer, sendMail } from './compose'

type Kind = 'to' | 'cc' | 'bcc'
const KINDS: Kind[] = ['to', 'cc', 'bcc']

/** Mail read only to know who someone writes to. Once per run of Atrium is enough. */
let history: MailMessage[] | null = null

function useKnownPeople(): MailAddress[] {
  const [older, setOlder] = useState(history)
  useEffect(() => {
    if (history) return
    history = []
    const { list } = getClient().mail
    Promise.all([list({ role: 'sent', limit: 200 }), list({ limit: 200 })])
      .then((pages) => {
        history = pages.flatMap((p) => p.messages)
        setOlder(history)
      })
      .catch(() => (history = null))
  }, [])
  return useMemo(() => {
    const { mail, contacts } = useStore.getState()
    const all = new Map([...(older ?? []), ...Object.values(mail.messages)].map((m) => [m.id, m]))
    const own = new Set(mail.boxes.map((b) => b.email.toLowerCase()))
    return mailPeople(all.values(), Object.values(contacts), own)
  }, [older])
}

export function Composer({ id }: { id: string }) {
  const draft = useStore((s) => s.mail.drafts.find((d) => d.id === id))
  if (!draft) return null
  return <Form draft={draft} />
}

function Form({ draft: d }: { draft: MailDraft }) {
  const all = useStore((s) => s.mail.boxes)
  const boxes = useMemo(() => all.filter((b) => b.kind === 'imap'), [all])
  const known = useKnownPeople()
  const { patchDraft, dropDraft, closeComposer, openDialog } = useStore.getState()
  const [typed, setTyped] = useState<Record<Kind, string>>({ to: '', cc: '', bcc: '' })
  const [copies, setCopies] = useState(d.cc.length + d.bcc.length > 0)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const root = useRef<HTMLElement>(null)
  const area = useRef<HTMLTextAreaElement>(null)
  const picker = useRef<HTMLInputElement>(null)

  const change = (patch: Partial<MailDraft>): void => {
    setError(null)
    patchDraft(d.id, { problem: undefined, ...patch })
  }
  const addFiles = (files: File[]): void => {
    if (files.length === 0) return
    const next = [...d.files, ...files]
    if (next.reduce((n, f) => n + f.size, 0) > MAX_FILES_SIZE)
      return setError('The files are larger than 25 MB together, which most mail servers refuse.')
    change({ files: next })
  }
  const dragging = useFileDrop(root, '.mail-composer', addFiles)

  // An answer starts above the quoted mail, a new one with who it is for.
  const toFirst = d.to.length === 0
  useEffect(() => {
    if (toFirst || !area.current) return
    area.current.focus()
    area.current.setSelectionRange(0, 0)
    area.current.scrollTop = 0
    // Only when it opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  /** Takes what was typed but is no chip yet along; null when it is no address. */
  const settle = (): MailDraft | null => {
    const next = { ...d }
    for (const kind of KINDS) {
      const { people, rest } = parseAddresses(typed[kind])
      if (rest) {
        setError(`“${rest}” is not an email address`)
        return null
      }
      next[kind] = addPeople(d[kind], people)
    }
    setTyped({ to: '', cc: '', bcc: '' })
    patchDraft(d.id, {
      to: next.to,
      cc: next.cc,
      bcc: next.bcc,
      mailboxId: boxes.some((b) => b.id === d.mailboxId) ? d.mailboxId : (boxes[0]?.id ?? ''),
    })
    return next
  }

  const send = (): void => {
    if (busy) return
    const next = settle()
    if (!next) return
    if (next.to.length + next.cc.length + next.bcc.length === 0)
      return setError('Fill in who gets this mail')
    if (next.subject.trim()) return sendMail(d.id)
    openDialog({
      type: 'confirm',
      title: 'Send without a subject?',
      text: 'People find a mail with a subject more easily.',
      action: 'Send anyway',
      run: () => sendMail(d.id),
    })
  }

  const save = async (): Promise<void> => {
    if (busy || !settle()) return
    setBusy(true)
    try {
      await saveToServer(d.id)
    } catch (e) {
      setBusy(false)
      setError(errorMessage(e, 'Could not save the draft. It is still here.'))
    }
  }

  const discard = (): void => {
    if (isUntouched(d)) return dropDraft(d.id)
    openDialog({
      type: 'confirm',
      title: 'Throw this mail away?',
      text: 'What you wrote here is gone after this.',
      action: 'Throw away',
      danger: true,
      run: () => dropDraft(d.id),
    })
  }

  const problem = error ?? d.problem
  return (
    <section
      ref={root}
      className={`mail-reader mail-composer${dragging ? ' dropping' : ''}`}
      aria-label="New mail"
      onKeyDown={(e) => {
        if (e.key !== 'Enter' || !hasMod(e)) return
        e.preventDefault()
        send()
      }}
      onPaste={(e) => {
        const files = [...e.clipboardData.files]
        if (files.length === 0) return
        e.preventDefault()
        addFiles(files)
      }}
    >
      <header className="mail-compose-head">
        <h2 className="truncate">{d.subject || (d.replyTo ? 'Reply' : 'New mail')}</h2>
        <button
          className="icon-btn"
          aria-label="Close and keep the draft"
          title="Close and keep the draft (Esc)"
          onClick={closeComposer}
        >
          <X size={17} />
        </button>
      </header>
      <div className="mail-fields">
        <div className="mail-field">
          <label htmlFor="mail-from">From</label>
          <select
            id="mail-from"
            value={d.mailboxId}
            // An answer belongs to the mailbox that got the mail.
            disabled={boxes.length < 2 || !!d.replyTo || !!d.replaces}
            onChange={(e) => change({ mailboxId: e.target.value })}
          >
            {boxes.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name === b.email ? b.email : `${b.name} <${b.email}>`}
              </option>
            ))}
          </select>
          {!copies && (
            <button className="link-btn" onClick={() => setCopies(true)}>
              Cc and Bcc
            </button>
          )}
        </div>
        {(copies ? KINDS : (['to'] as Kind[])).map((kind) => (
          <AddressField
            key={kind}
            label={kind === 'to' ? 'To' : kind === 'cc' ? 'Cc' : 'Bcc'}
            people={d[kind]}
            text={typed[kind]}
            known={known}
            autoFocus={kind === 'to' && toFirst}
            onChange={(people) => change({ [kind]: people })}
            onText={(text) => {
              setError(null)
              setTyped((t) => ({ ...t, [kind]: text }))
            }}
          />
        ))}
        <div className="mail-field">
          <label htmlFor="mail-subject">Subject</label>
          <input
            id="mail-subject"
            type="text"
            value={d.subject}
            maxLength={500}
            dir="auto"
            onChange={(e) => change({ subject: e.target.value })}
          />
        </div>
      </div>
      <textarea
        ref={area}
        className="mail-body scroll"
        aria-label="Text of the mail"
        value={d.text}
        dir="auto"
        onChange={(e) => change({ text: e.target.value })}
      />
      {(d.files.length > 0 || !!d.forwardFiles?.length) && (
        <ul className="mail-files" aria-label="Files">
          {d.forwardFiles?.map((name, i) => (
            <li key={`f${i}`}>
              <span className="mail-file">
                <FileIcon size={18} aria-hidden="true" />
                <span>
                  <b className="truncate">{name || 'File'}</b>
                  <small>From the old mail</small>
                </span>
              </span>
              {i === 0 && (
                <button
                  className="icon-btn small"
                  aria-label="Leave out the files of the old mail"
                  title="Leave out the files of the old mail"
                  onClick={() => change({ forward: undefined, forwardFiles: undefined })}
                >
                  <X size={14} />
                </button>
              )}
            </li>
          ))}
          {d.files.map((f, i) => (
            <li key={`${f.name}${i}`}>
              <span className="mail-file">
                <FileIcon size={18} aria-hidden="true" />
                <span>
                  <b className="truncate">{f.name}</b>
                  <small>{formatFileSize(f.size)}</small>
                </span>
              </span>
              <button
                className="icon-btn small"
                aria-label={`Remove ${f.name}`}
                title="Remove"
                onClick={() => change({ files: d.files.filter((_, n) => n !== i) })}
              >
                <X size={14} />
              </button>
            </li>
          ))}
        </ul>
      )}
      {problem && <ErrorLine text={td(problem)} />}
      <footer className="mail-compose-foot">
        <button
          className="btn primary"
          disabled={busy || boxes.length === 0}
          title="Send (Ctrl+Enter)"
          onClick={send}
        >
          <Send size={15} aria-hidden="true" /> Send
        </button>
        <button
          className="icon-btn"
          aria-label="Add files"
          title="Add files"
          onClick={() => picker.current?.click()}
        >
          <Paperclip size={17} />
        </button>
        <input
          ref={picker}
          type="file"
          multiple
          hidden
          onChange={(e) => {
            addFiles([...(e.target.files ?? [])])
            e.target.value = ''
          }}
        />
        <span className="mail-tools-gap" />
        <button className="btn" disabled={busy} onClick={() => void save()}>
          {busy ? 'Saving…' : 'Save draft'}
        </button>
        <button
          className="icon-btn"
          aria-label="Throw away"
          title="Throw away"
          disabled={busy}
          onClick={discard}
        >
          <Trash2 size={17} />
        </button>
      </footer>
      {dragging && <div className="mail-drop">Drop files to add them</div>}
    </section>
  )
}
