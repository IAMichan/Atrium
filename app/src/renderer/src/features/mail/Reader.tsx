import {
  Archive,
  ArrowLeft,
  Download,
  File as FileIcon,
  Folder,
  FolderInput,
  Forward,
  Inbox,
  Mail,
  MoreHorizontal,
  PenLine,
  Reply,
  ReplyAll,
  ShieldAlert,
  Star,
  Trash2,
  type LucideIcon,
} from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { getClient } from '@/api/session'
import type { MailAddress, MailAttachment, MailBody, MailMessage } from '@/api/mail'
import { Avatar } from '@/components/Avatar'
import { Popover } from '@/components/Popover'
import { downloadBlob } from '@/lib/files'
import { folderName, formatAddress, personName } from '@/lib/mail'
import { showMailKey, type MailKey } from '@/lib/mailKeys'
import { plainText } from '@/lib/richtext'
import { formatFileSize } from '@/lib/time'
import { useStore } from '@/store'
import { errorMessage } from '../dialogs/kit'
import { answerMail, continueDraft, mailWhen } from './compose'
import { toggleStar, toggleUnread } from './keys'

export function Reader({ id }: { id: string }) {
  const m = useStore((s) => s.mail.messages[id])
  const body = useStore((s) => s.mail.bodies[id])
  const problem = useStore((s) => s.mail.problems[id])
  const box = useStore((s) => s.mail.boxes.find((b) => b.id === m?.mailbox_id))
  const [images, setImages] = useState(false)
  const { loadMailBody } = useStore.getState()

  if (!m) {
    return (
      <section className="mail-reader" aria-label="Mail">
        {problem ? (
          <div className="empty">
            <h2>This mail is not here any more</h2>
            <p>{problem}</p>
          </div>
        ) : (
          <div className="empty">
            <span className="spinner" role="status" aria-label="Opening" />
          </div>
        )}
      </section>
    )
  }
  const files = (body?.attachments ?? []).filter((a) => !a.inline)
  return (
    <section className="mail-reader" aria-label="Mail">
      <Toolbar m={m} body={body} />
      <header className="mail-head">
        <h2 dir="auto">{m.subject || 'No subject'}</h2>
        <div className="mail-who">
          <Avatar name={personName(m.from)} seed={m.from.email} size={36} />
          <div>
            <div className="mail-from">
              <b className="truncate" dir="auto">
                {personName(m.from)}
              </b>
              {m.from.name && <span className="truncate">{m.from.email}</span>}
            </div>
            <People to={m.to ?? []} cc={m.cc ?? []} own={box?.email ?? ''} />
          </div>
          <time dateTime={new Date(m.date).toISOString()}>{mailWhen(m.date)}</time>
        </div>
        {files.length > 0 && <Files id={id} files={files} />}
      </header>
      {body?.remote_images && !images && (
        <div className="mail-notice">
          <span>
            Pictures from the internet are off. They tell the sender that you opened this.
          </span>
          <button className="btn" onClick={() => setImages(true)}>
            Load images
          </button>
        </div>
      )}
      {body ? (
        body.has_html ? (
          // A new frame for every address: changing it would add to the history of the window.
          <iframe
            key={String(images)}
            className="mail-frame"
            title={m.subject || 'Mail'}
            src={getClient().mail.frameUrl(id, images)}
            sandbox="allow-popups allow-popups-to-escape-sandbox"
            referrerPolicy="no-referrer"
          />
        ) : (
          <div className="mail-text scroll" tabIndex={0} dir="auto">
            {plainText(body.text ?? '')}
          </div>
        )
      ) : problem ? (
        <div className="empty">
          <h2>This mail could not be opened</h2>
          <p>{problem}</p>
          <button className="btn" onClick={() => void loadMailBody(id)}>
            Try again
          </button>
        </div>
      ) : (
        <div className="empty">
          <span className="spinner" role="status" aria-label="Opening" />
        </div>
      )}
    </section>
  )
}

function Tool({
  icon: Icon,
  label,
  action,
  on,
  onClick,
}: {
  icon: LucideIcon
  label: string
  action?: MailKey
  on?: boolean
  onClick: () => void
}) {
  const hotkeys = useStore((s) => s.prefs.hotkeys)
  const keys = action ? showMailKey(action, hotkeys) : ''
  return (
    <button
      className={`icon-btn${on ? ' on' : ''}`}
      aria-label={label}
      aria-pressed={on}
      title={keys ? `${label} (${keys})` : label}
      onClick={onClick}
    >
      <Icon size={17} />
    </button>
  )
}

function Toolbar({ m, body }: { m: MailMessage; body: MailBody | undefined }) {
  const role = useStore(
    (s) => s.mail.folders[m.mailbox_id]?.find((f) => f.id === m.folder_id)?.role,
  )
  const { moveMail, closeMessageMail, loadMailFolders } = useStore.getState()
  // Which folder this is in decides what the buttons do.
  useEffect(() => {
    if (!useStore.getState().mail.folders[m.mailbox_id]) void loadMailFolders(m.mailbox_id)
  }, [m.mailbox_id, loadMailFolders])
  const ids = [m.id]
  const several = (m.to?.length ?? 0) + (m.cc?.length ?? 0) > 1
  return (
    <div className="mail-tools" role="toolbar" aria-label="Actions for this mail">
      <button
        className="icon-btn mail-back"
        aria-label="Back"
        title="Back"
        onClick={closeMessageMail}
      >
        <ArrowLeft size={17} />
      </button>
      {role === 'drafts' ? (
        <button
          className="btn primary"
          disabled={!body}
          onClick={() => body && continueDraft(body)}
        >
          <PenLine size={15} aria-hidden="true" /> Continue writing
        </button>
      ) : (
        <>
          <Tool
            icon={Reply}
            label="Reply"
            action="reply"
            onClick={() => void answerMail(m.id, 'reply')}
          />
          {several && (
            <Tool
              icon={ReplyAll}
              label="Reply to all"
              action="replyAll"
              onClick={() => void answerMail(m.id, 'replyAll')}
            />
          )}
          <Tool
            icon={Forward}
            label="Forward"
            action="forward"
            onClick={() => void answerMail(m.id, 'forward')}
          />
        </>
      )}
      <span className="mail-tools-gap" />
      <Tool
        icon={Star}
        label={m.starred ? 'Remove the star' : 'Add a star'}
        action="star"
        on={m.starred}
        onClick={() => toggleStar(ids)}
      />
      {role === 'archive' || role === 'trash' || role === 'junk' ? (
        <Tool
          icon={Inbox}
          label="Move to the inbox"
          onClick={() => void moveMail(ids, { role: 'inbox' })}
        />
      ) : (
        <Tool
          icon={Archive}
          label="Archive"
          action="archive"
          onClick={() => void moveMail(ids, { role: 'archive' })}
        />
      )}
      {role !== 'trash' && (
        <Tool
          icon={Trash2}
          label="Move to the trash"
          action="trash"
          onClick={() => void moveMail(ids, { role: 'trash' })}
        />
      )}
      <MoveMenu m={m} />
      <Popover
        label="More actions"
        trigger={(p) => (
          <button className="icon-btn" aria-label="More actions" title="More actions" {...p}>
            <MoreHorizontal size={17} />
          </button>
        )}
      >
        {(close) => (
          <>
            <MenuButton
              icon={Mail}
              label={m.unread ? 'Mark as read' : 'Mark as unread'}
              onClick={() => {
                close()
                toggleUnread(ids)
              }}
            />
            {role !== 'junk' && (
              <MenuButton
                icon={ShieldAlert}
                label="Move to junk"
                onClick={() => {
                  close()
                  void moveMail(ids, { role: 'junk' })
                }}
              />
            )}
          </>
        )}
      </Popover>
    </div>
  )
}

function MenuButton({
  icon: Icon,
  label,
  onClick,
}: {
  icon: LucideIcon
  label: ReactNode
  onClick: () => void
}) {
  return (
    <button type="button" className="menu-item" onClick={onClick}>
      <Icon size={15} aria-hidden="true" /> <span className="truncate">{label}</span>
    </button>
  )
}

function MoveMenu({ m }: { m: MailMessage }) {
  const folders = useStore((s) => s.mail.folders[m.mailbox_id])
  const list = (folders ?? []).filter(
    (f) => f.id !== m.folder_id && f.role !== 'drafts' && f.role !== 'sent',
  )
  return (
    <Popover
      label="Move to a folder"
      className="mail-move scroll"
      trigger={(p) => (
        <button className="icon-btn" aria-label="Move to a folder" title="Move to a folder" {...p}>
          <FolderInput size={17} />
        </button>
      )}
    >
      {(close) =>
        list.map((f) => (
          <MenuButton
            key={f.id}
            icon={Folder}
            label={folderName(f)}
            onClick={() => {
              close()
              void useStore.getState().moveMail([m.id], { folder: f })
            }}
          />
        ))
      }
    </Popover>
  )
}

/** "To you and 3 others"; a click shows every address. */
function People({ to, cc, own }: { to: MailAddress[]; cc: MailAddress[]; own: string }) {
  const [open, setOpen] = useState(false)
  const all = [...to, ...cc]
  if (all.length === 0) return <span className="mail-to">No recipients shown</span>
  const name = (a: MailAddress): string =>
    `${a.email.toLowerCase() === own.toLowerCase() ? 'you' : personName(a)}`
  if (open)
    return (
      <dl className="mail-people">
        <dt>To</dt>
        <dd>{to.map(formatAddress).join(', ')}</dd>
        {cc.length > 0 && (
          <>
            <dt>Cc</dt>
            <dd>{cc.map(formatAddress).join(', ')}</dd>
          </>
        )}
      </dl>
    )
  const first = all.slice(0, 2).map(name).join(', ')
  const more = all.length - 2
  return (
    <button className="mail-to truncate" title="Show all addresses" onClick={() => setOpen(true)}>
      {more > 0 ? `To ${first} and ${more} more` : `To ${first}`}
    </button>
  )
}

const PREVIEW = /^image\/(png|jpeg|gif|webp|bmp|avif)$/
/** Larger pictures only load when someone asks for them. */
const MAX_PREVIEW = 4 * 1024 * 1024

function Files({ id, files }: { id: string; files: MailAttachment[] }) {
  const [busy, setBusy] = useState<string | null>(null)
  const [broken, setBroken] = useState<string[]>([])
  const { showToast, openDialog } = useStore.getState()

  const save = async (a: MailAttachment): Promise<void> => {
    setBusy(a.part)
    try {
      downloadBlob(await getClient().mail.file(id, a.part), a.name || 'file')
    } catch (error) {
      showToast(errorMessage(error, 'Could not get this file'), { tone: 'error' })
    }
    setBusy(null)
  }

  return (
    <ul className="mail-files" aria-label="Files">
      {files.map((a) => {
        const picture = PREVIEW.test(a.type)
        const url = getClient().mail.fileUrl(id, a.part)
        const text = (
          <>
            {picture && a.size <= MAX_PREVIEW && !broken.includes(a.part) ? (
              <img
                src={url}
                alt=""
                loading="lazy"
                draggable={false}
                onError={() => setBroken((b) => [...b, a.part])}
              />
            ) : (
              <FileIcon size={18} aria-hidden="true" />
            )}
            <span>
              <b className="truncate">
                <bdi>{a.name || 'File'}</bdi>
              </b>
              <small>{formatFileSize(a.size)}</small>
            </span>
          </>
        )
        return (
          <li key={a.part}>
            <button
              className="mail-file"
              title={picture ? 'Show' : 'Download'}
              disabled={busy === a.part}
              onClick={() =>
                picture
                  ? openDialog({
                      type: 'mail-picture',
                      url,
                      name: a.name || 'Picture',
                      save: () => void save(a),
                    })
                  : void save(a)
              }
            >
              {text}
            </button>
            <button
              className="icon-btn small"
              aria-label={`Download ${a.name || 'file'}`}
              title="Download"
              disabled={busy === a.part}
              onClick={() => void save(a)}
            >
              {busy === a.part ? <span className="spinner" /> : <Download size={15} />}
            </button>
          </li>
        )
      })}
    </ul>
  )
}
