import { Pencil, Plus } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { Mailbox } from '@/api/mail'
import { getClient } from '@/api/session'
import { td } from '@/lib/i18n'
import { CHECK_MINUTES } from '@/lib/mailPrefs'
import { useStore } from '@/store'
import { errorMessage } from '../dialogs/kit'
import { Group, Problem, Row, Segmented } from '../settings-parts/kit'
import { BoxMark, boxProblem, boxStatus } from './BoxMark'
import { confirmRemoveMailbox } from './EditMailbox'

const AWAKE = [1, 2, 3, 5, 10].map((v) => ({ value: v, label: String(v) }))
const CHECK = CHECK_MINUTES.map((v) => ({ value: v, label: v === 0 ? 'Never' : `${v} min` }))

export function MailSettings() {
  const boxes = useStore((s) => s.mail.boxes)
  const settings = useStore((s) => s.mail.webSettings)
  const web = boxes.some((b) => b.kind === 'web')
  const { openDialog, setMailWeb } = useStore.getState()
  return (
    <Group title="Mailboxes">
      {boxes.length === 0 && (
        <div className="srow stacked">
          <div className="srow-text">
            <b>No mailboxes yet</b>
            <span>Read and write your mail next to your chats: Outlook, Gmail or any other.</span>
          </div>
        </div>
      )}
      {boxes.map((b) => (
        <MailboxRow key={b.id} box={b} />
      ))}
      <div className="srow srow-foot">
        <button
          className="btn"
          type="button"
          id="s-add-mailbox"
          onClick={() => openDialog({ type: 'mail-add' })}
        >
          <Plus size={15} aria-hidden="true" /> Add mailbox
        </button>
      </div>
      {boxes.some((b) => b.kind === 'imap') && <MailLinks />}
      {web && (
        <>
          <Row
            id="mail-awake"
            title="Web mailboxes that stay awake"
            hint="These open at once. Every page takes a few hundred MB of memory; the others load again when you open them."
          >
            <Segmented
              label="Web mailboxes that stay awake"
              value={settings.awake}
              options={
                AWAKE.some((o) => o.value === settings.awake)
                  ? AWAKE
                  : [...AWAKE, { value: settings.awake, label: String(settings.awake) }]
              }
              onChange={(awake) => setMailWeb({ awake })}
            />
          </Row>
          <Row
            id="mail-check"
            title="Look for new mail in the others"
            hint="Atrium opens a sleeping page for a moment to see how much is unread."
          >
            <Segmented
              label="Look for new mail in the others"
              value={settings.checkMinutes}
              options={CHECK}
              onChange={(checkMinutes) => setMailWeb({ checkMinutes })}
            />
          </Row>
        </>
      )}
    </Group>
  )
}

/** Whether a click on an address in another program opens a mail here. The system decides. */
function MailLinks() {
  const [on, setOn] = useState<boolean | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    window.atrium
      ?.mailtoDefault?.(false)
      .then(setOn)
      .catch(() => undefined)
  }, [])
  if (on === null) return null
  const choose = async (): Promise<void> => {
    const accepted = (await window.atrium?.mailtoDefault?.(true).catch(() => false)) ?? false
    setOn(accepted)
    setError(
      accepted
        ? null
        : 'Your computer did not accept this. Choose Atrium in its settings for default apps.',
    )
  }
  return (
    <Row
      id="mail-links"
      title="Open mail links in Atrium"
      hint="When you click an email address in another program, a new mail opens here."
    >
      {on ? (
        <span className="mail-links-on">Atrium opens them</span>
      ) : (
        <button type="button" className="btn" onClick={() => void choose()}>
          Use Atrium
        </button>
      )}
      {error && <Problem text={error} />}
    </Row>
  )
}

function MailboxRow({ box }: { box: Mailbox }) {
  const web = useStore((s) => s.mail.web[box.id])
  const [error, setError] = useState<string | null>(null)
  const problem = boxProblem(box, web)
  const { openDialog, openMail } = useStore.getState()
  return (
    <div className="srow account">
      <BoxMark box={box} size={36} />
      <div className="srow-text">
        <b className="truncate">
          <bdi>{box.name}</bdi>
        </b>
        <span className="truncate">
          <span className={`status-dot${problem ? ' warn' : ' ok'}`} /> {boxStatus(box, web)}
          {box.email !== box.name && ` · ${box.email}`}
        </span>
        {problem && box.error && <span>{td(box.error)}</span>}
        {box.secret_in === 'file' && (
          <span>No keychain on this computer: the password is in a file only you can read.</span>
        )}
        {error && <Problem text={error} />}
      </div>
      <div className="srow-actions">
        {box.state === 'needs_password' ? (
          <button
            type="button"
            className="btn"
            onClick={() => openDialog({ type: 'mail-edit', id: box.id })}
          >
            {box.provider === 'microsoft' ? 'Sign in' : 'New password'}
          </button>
        ) : box.state === 'offline' ? (
          <button
            type="button"
            className="btn"
            onClick={() => {
              setError(null)
              getClient()
                .mail.reconnect(box.id)
                .catch((e: unknown) => setError(errorMessage(e)))
            }}
          >
            Reconnect
          </button>
        ) : (
          problem && (
            <button
              type="button"
              className="btn"
              onClick={() => openMail({ mailbox: box.id, folder: null })}
            >
              Open
            </button>
          )
        )}
        <button
          type="button"
          className="icon-btn"
          aria-label={`Edit ${box.name}`}
          title="Edit"
          onClick={() => openDialog({ type: 'mail-edit', id: box.id })}
        >
          <Pencil size={14} aria-hidden="true" />
        </button>
        <button type="button" className="btn quiet" onClick={() => confirmRemoveMailbox(box)}>
          Remove
        </button>
      </div>
    </div>
  )
}
