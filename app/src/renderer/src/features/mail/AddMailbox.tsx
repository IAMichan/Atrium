import { ExternalLink } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { getClient } from '@/api/session'
import type { Mailbox, MailProvider, MailServer, NewMailbox } from '@/api/mail'
import type { AgentRequest } from '@/api/types'
import { LABEL_COLORS } from '@/lib/labels'
import { boxColor, emailsIn } from '@/lib/mail'
import { useStore } from '@/store'
import { Buttons, Modal, closeDialog, errorMessage, useAction } from '../dialogs/kit'

interface Way {
  provider: MailProvider
  title: string
  text: string
  /** Runs in the page of the provider; several can be added at once. */
  web: boolean
}

const WAYS: Way[] = [
  {
    provider: 'outlook',
    title: 'Outlook for work or school',
    text: 'Opens in its own page. You sign in at Microsoft, as in a browser.',
    web: true,
  },
  {
    provider: 'gmail',
    title: 'Gmail',
    text: 'The fastest way: mail is on this computer, and you can search and write in Atrium.',
    web: false,
  },
  {
    provider: 'outlook-live',
    title: 'Outlook.com or Hotmail',
    text: 'Opens in its own page. You sign in at Microsoft, as in a browser.',
    web: true,
  },
  {
    provider: 'gmail-web',
    title: 'Gmail in its own page',
    text: 'For when app passwords are not allowed, such as at some companies.',
    web: true,
  },
  {
    provider: 'imap',
    title: 'Another mailbox',
    text: 'iCloud, Fastmail, your own domain: anything with IMAP and a password.',
    web: false,
  },
  {
    provider: 'owa',
    title: 'Outlook on your own server',
    text: 'The web mail of your organisation, in its own page.',
    web: true,
  },
]

const APP_PASSWORDS = 'https://myaccount.google.com/apppasswords'

const IMAP: MailServer = { host: '', port: 993, security: 'tls' }
const SMTP: MailServer = { host: '', port: 465, security: 'tls' }

/** The colour that the fewest mailboxes have. */
function freeColor(): string {
  const used = useStore.getState().mail.boxes.map((b) => boxColor(b).toUpperCase())
  const count = (c: string): number => used.filter((u) => u === c).length
  return LABEL_COLORS.reduce((best, c) => (count(c) < count(best) ? c : best))
}

export function AddMailbox({ ask }: { ask?: AgentRequest }) {
  const asked = ask?.mailboxes?.[0]
  const boxes = useStore((s) => s.mail.boxes)
  const [text, setText] = useState(asked?.email ?? '')
  const [picked, setPicked] = useState<MailProvider | null>(asked?.provider ?? null)
  const [guessed, setGuessed] = useState<MailProvider | null>(null)
  const [guessing, setGuessing] = useState(false)
  const [name, setName] = useState(asked?.name ?? '')
  const [username, setUsername] = useState(asked?.username ?? '')
  const [password, setPassword] = useState('')
  const [imap, setImap] = useState(asked?.imap ?? IMAP)
  const [smtp, setSmtp] = useState(asked?.smtp ?? SMTP)
  const [url, setUrl] = useState('')
  const [choosing, setChoosing] = useState(false)
  const [shared, setShared] = useState(asked?.session_of ?? '')
  const { busy, error, setError, run } = useAction()
  const finished = useRef(false)

  const emails = useMemo(() => emailsIn(text), [text])
  const several = emails.length > 1
  const first = emails[0] ?? ''

  // The address says who the provider is; what someone picked by hand stays.
  useEffect(() => {
    if (!first) return
    let stale = false
    const timer = setTimeout(() => {
      setGuessing(true)
      getClient()
        .mail.guess(first)
        .then((g) => {
          if (stale) return
          setGuessed(g.provider)
          if (g.imap) setImap(g.imap)
          if (g.smtp) setSmtp(g.smtp)
        })
        .catch(() => undefined)
        .finally(() => !stale && setGuessing(false))
    }, 350)
    return () => {
      stale = true
      setGuessing(false)
      clearTimeout(timer)
    }
  }, [first])

  const ways = several ? WAYS.filter((w) => w.web && w.provider !== 'owa') : WAYS
  const wanted = picked ?? guessed
  const way =
    ways.find((w) => w.provider === wanted) ??
    (several ? ways.find((w) => w.provider === 'outlook') : undefined)
  // Once it is clear what this is, the other ways step aside for the fields that matter.
  const listed = way && !choosing ? [way] : ways
  const signedIn = boxes.filter(
    (b) => b.kind === 'web' && b.provider === 'outlook' && !b.session_of,
  )

  const close = (): void => {
    closeDialog()
    if (ask && !finished.current)
      void useStore
        .getState()
        .answerAgent(ask, 'declined')
        .catch(() => undefined)
  }

  const bodyFor = (email: string, w: Way): NewMailbox => ({
    provider: w.provider,
    email,
    name: several ? '' : name.trim(),
    ...(w.web ? {} : { password }),
    ...(w.provider === 'imap' ? { username: username.trim(), imap, smtp } : {}),
    ...(w.provider === 'owa' ? { url: url.trim() } : {}),
    ...(w.provider === 'outlook' && shared ? { session_of: shared } : {}),
  })

  const submit = (): void => {
    if (emails.length === 0) return setError('Fill in an email address')
    if (!way) return setError('Choose what kind of mailbox this is')
    void run(async () => {
      const added: Mailbox[] = []
      const failed: string[] = []
      let problem: unknown
      for (const email of emails) {
        try {
          const box = await getClient().mail.add(bodyFor(email, way))
          const color = freeColor()
          useStore.getState().mailboxAdded({ ...box, color })
          // A colour of its own tells ten mailboxes apart. Without it they work just as well.
          void useStore
            .getState()
            .patchMailbox(box.id, { color })
            .catch(() => undefined)
          added.push(box)
        } catch (e) {
          problem = e
          failed.push(email)
        }
      }
      if (failed.length > 0) {
        // What worked is in the list; only the rest stays to try again.
        setText(failed.join('\n'))
        throw several ? new Error(`${failed.join(', ')}: ${errorMessage(problem)}`) : problem
      }
      finished.current = true
      closeDialog()
      const s = useStore.getState()
      if (ask) void s.answerAgent(ask, 'done').catch(() => undefined)
      const box = added[0]
      if (!box) return
      s.openMail({ mailbox: box.id, folder: null })
      if (box.secret_in === 'file')
        s.showToast(
          'This computer has no keychain, so the password is in a file that only you can read',
        )
    })
  }

  const server = (
    label: string,
    value: MailServer,
    set: (s: MailServer) => void,
    example: string,
  ) => (
    <fieldset className="mail-server-fields">
      <legend className="dlg-label">{label}</legend>
      <input
        className="input"
        value={value.host}
        placeholder={example}
        aria-label={`${label}: server`}
        spellCheck={false}
        onChange={(e) => set({ ...value, host: e.target.value })}
      />
      <input
        className="input"
        inputMode="numeric"
        value={value.port || ''}
        aria-label={`${label}: port`}
        onChange={(e) => set({ ...value, port: Number(e.target.value.replace(/\D/g, '')) })}
      />
      <select
        className="input select"
        value={value.security}
        aria-label={`${label}: security`}
        onChange={(e) => set({ ...value, security: e.target.value as MailServer['security'] })}
      >
        <option value="tls">TLS</option>
        <option value="starttls">STARTTLS</option>
        <option value="none">None (this computer only)</option>
      </select>
    </fieldset>
  )

  return (
    <Modal
      label="Add mailbox"
      title="Add mailbox"
      sub={
        ask
          ? 'Your AI agent asks for this mailbox. You type the password here; the agent does not see it.'
          : undefined
      }
      width={540}
      onClose={close}
      onSubmit={submit}
      busy={busy}
      error={error}
      foot={
        <Buttons
          onClose={close}
          label={several ? `Add ${emails.length} mailboxes` : 'Add mailbox'}
          busyLabel="Checking…"
          busy={busy}
          disabled={emails.length === 0 || !way}
        />
      }
    >
      <label className="mail-form-field">
        <span className="dlg-label">Email address</span>
        <textarea
          className="input dlg-textarea"
          data-autofocus
          rows={Math.min(6, Math.max(1, text.split('\n').length))}
          value={text}
          placeholder="name@example.com"
          spellCheck={false}
          onChange={(e) => {
            setText(e.target.value)
            setError(null)
          }}
          onKeyDown={(e) => {
            // Enter goes on, unless this is a list of several.
            if (e.key !== 'Enter' || e.shiftKey || text.includes('\n')) return
            e.preventDefault()
            e.currentTarget.form?.requestSubmit()
          }}
        />
        <span className="dlg-meta">Several web mailboxes at once? Paste one address per line.</span>
      </label>

      {emails.length > 0 && (
        <div className="mail-ways" role="radiogroup" aria-label="Kind of mailbox">
          {listed.map((w) => (
            <label key={w.provider} className="mail-way">
              <input
                type="radio"
                name="way"
                checked={way?.provider === w.provider}
                onChange={() => {
                  setPicked(w.provider)
                  setChoosing(false)
                  setError(null)
                }}
              />
              <span>
                <b>
                  {w.title}
                  {!several && !guessing && guessed === w.provider && (
                    <span className="label-chip">Fits this address</span>
                  )}
                </b>
                <span>{w.text}</span>
              </span>
            </label>
          ))}
        </div>
      )}
      {emails.length > 0 && listed.length < ways.length && (
        <button type="button" className="link-btn mail-way-more" onClick={() => setChoosing(true)}>
          Choose something else
        </button>
      )}

      {way?.provider === 'gmail' && (
        <>
          <p className="dlg-note">
            Google asks for an app password: 16 letters that only open your mail, and that you can
            withdraw at any time. It needs 2-step verification to be on.{' '}
            <a href={APP_PASSWORDS} target="_blank" rel="noreferrer">
              Make an app password <ExternalLink size={12} aria-hidden="true" />
            </a>
          </p>
          <label className="mail-form-field">
            <span className="dlg-label">App password</span>
            <input
              className="input"
              type="password"
              value={password}
              autoComplete="off"
              placeholder="abcd efgh ijkl mnop"
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
        </>
      )}

      {way?.provider === 'imap' && (
        <>
          <label className="mail-form-field">
            <span className="dlg-label">Password</span>
            <input
              className="input"
              type="password"
              value={password}
              autoComplete="off"
              onChange={(e) => setPassword(e.target.value)}
            />
            <span className="dlg-meta">
              Some providers, such as iCloud, want a separate app password here.
            </span>
          </label>
          {server('Incoming mail (IMAP)', imap, setImap, 'imap.example.com')}
          {server('Outgoing mail (SMTP)', smtp, setSmtp, 'smtp.example.com')}
          <label className="mail-form-field">
            <span className="dlg-label">Username (optional)</span>
            <input
              className="input"
              value={username}
              placeholder={first}
              spellCheck={false}
              onChange={(e) => setUsername(e.target.value)}
            />
          </label>
        </>
      )}

      {way?.provider === 'owa' && (
        <label className="mail-form-field">
          <span className="dlg-label">Address of the web mail</span>
          <input
            className="input"
            type="url"
            value={url}
            placeholder="https://mail.example.com/owa/"
            spellCheck={false}
            onChange={(e) => setUrl(e.target.value)}
          />
        </label>
      )}

      {way?.provider === 'outlook' && signedIn.length > 0 && (
        <label className="mail-form-field">
          <span className="dlg-label">Sign-in</span>
          <select
            className="input select"
            value={shared}
            onChange={(e) => setShared(e.target.value)}
          >
            <option value="">Its own sign-in</option>
            {signedIn.map((b) => (
              <option key={b.id} value={b.id}>
                {`Shared mailbox, opens with ${b.name}`}
              </option>
            ))}
          </select>
          <span className="dlg-meta">
            A shared mailbox has no password of its own: it opens with the account that has access.
          </span>
        </label>
      )}

      {way && !several && (
        <label className="mail-form-field">
          <span className="dlg-label">Name (optional)</span>
          <input
            className="input"
            value={name}
            maxLength={60}
            placeholder="Work"
            onChange={(e) => setName(e.target.value)}
          />
          {!way.web && (
            <span className="dlg-meta">People you write to see this name as the sender.</span>
          )}
        </label>
      )}
    </Modal>
  )
}
