import { useState } from 'react'
import type { Chat } from '@/api/types'
import type { MailShare } from '@/lib/share'
import { Buttons, closeDialog, Modal, useAction } from '../dialogs/kit'
import { ChatPicker } from '../dialogs/Pickers'
import { putInChat } from './share'

/** Picks one chat for the text or a file of a mail. It opens there; nothing is sent. */
export function ShareDialog({ share }: { share: MailShare }) {
  const [chat, setChat] = useState<Chat | null>(null)
  const [text, setText] = useState('text' in share ? share.text : '')
  const { busy, error, run } = useAction()
  const file = 'file' in share ? share.file : null
  const go = (): void => {
    if (chat) void run(() => putInChat(file ? share : { text }, chat))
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
          disabled={!chat || (!file && !text.trim())}
        />
      }
    >
      {file ? (
        <blockquote className="dlg-quote tight">
          <b>
            <bdi>{file.name || 'File'}</bdi>
          </b>
        </blockquote>
      ) : (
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
        fits={(c) => !c.read_only && (!file || c.capabilities.attachments)}
        disabled={busy}
      />
    </Modal>
  )
}
