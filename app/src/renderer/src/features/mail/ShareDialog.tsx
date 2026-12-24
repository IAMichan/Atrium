import { useState } from 'react'
import type { Chat } from '@/api/types'
import { displayName } from '@/lib/files'
import type { MailShare } from '@/lib/share'
import { Buttons, closeDialog, Modal, useAction } from '../dialogs/kit'
import { ChatPicker } from '../dialogs/Pickers'
import { putInChat } from './share'

const SHOWN = 3

/** Picks one chat for something of a mail or of another program. It opens there; nothing is sent. */
export function ShareDialog({ share }: { share: MailShare }) {
  const [chat, setChat] = useState<Chat | null>(null)
  const [text, setText] = useState('text' in share ? share.text : '')
  const { busy, error, run } = useAction()
  const files = 'files' in share ? share.files : 'file' in share ? [share.file] : []
  const hasFiles = files.length > 0
  const go = (): void => {
    if (chat) void run(() => putInChat('file' in share ? share : { ...share, text }, chat))
  }
  return (
    <Modal
      label="Send to a chat"
      title="Send to a chat"
      sub="The chat opens with this in the message field. You send it yourself."
      width={480}
      fill
      onClose={closeDialog}
      onSubmit={go}
      busy={busy}
      error={error}
      foot={
        <Buttons
          onClose={closeDialog}
          label="Open chat"
          busy={busy}
          busyLabel="One moment…"
          disabled={!chat || (!hasFiles && !text.trim())}
        />
      }
    >
      {hasFiles && (
        <blockquote className="dlg-quote tight">
          {files.slice(0, SHOWN).map((f, i) => (
            <b key={i}>
              <bdi>{displayName(f.name) || 'File'}</bdi>
            </b>
          ))}
          {files.length > SHOWN && <span>{`and ${files.length - SHOWN} more`}</span>}
        </blockquote>
      )}
      {(!hasFiles || ('text' in share && share.text)) && (
        <textarea
          className="input mail-share-text scroll"
          aria-label="Text"
          value={text}
          rows={6}
          dir="auto"
          onChange={(e) => setText(e.target.value)}
        />
      )}
      <ChatPicker
        selected={new Set(chat ? [chat.id] : [])}
        onToggle={(c) => setChat(chat?.id === c.id ? null : c)}
        limit={2}
        fits={(c) => !c.read_only && (!hasFiles || c.capabilities.attachments)}
        disabled={busy}
      />
    </Modal>
  )
}
