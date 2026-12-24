import { getClient } from '@/api/session'
import type { MailAttachment } from '@/api/mail'
import type { Chat, Message } from '@/api/types'
import { displayName } from '@/lib/files'
import { addToDraft, mailForChat, messageForMail, type MailShare } from '@/lib/share'
import { formatFileSize } from '@/lib/time'
import { useStore } from '@/store'
import { conversationKeyOfChat } from '@/store/selectors'
import { errorMessage } from '../dialogs/kit'
import { srcOf } from '../thread-parts/save'
import { MAX_FILES_SIZE, mailWhen } from './compose'

/** What is selected in the text of the open mail. An HTML mail is a page of its own, closed to us. */
function selectedText(): string {
  const selection = window.getSelection()
  const node = selection?.anchorNode
  const element = node instanceof Element ? node : node?.parentElement
  return element?.closest('.mail-text') ? (selection?.toString().trim() ?? '') : ''
}

/** Asks for a chat to put the text of a mail in, or what is selected of it. */
export async function shareMail(id: string): Promise<void> {
  const part = selectedText()
  const { loadMailBody, openDialog, showToast } = useStore.getState()
  const m = await loadMailBody(id)
  if (!m) return showToast('This mail could not be opened', { tone: 'error' })
  const text = mailForChat(m, mailWhen(m.date), part || undefined)
  openDialog({ type: 'mail-share', share: { text } })
}

export const shareMailFile = (message: string, file: MailAttachment): void =>
  useStore.getState().openDialog({ type: 'mail-share', share: { message, file } })

/** Opens the chat with it in the message field. The person sends it. */
export async function putInChat(share: MailShare, chat: Chat): Promise<void> {
  let files: File[] = 'files' in share ? share.files : []
  if ('file' in share) {
    const { part, name, type } = share.file
    const blob = await getClient().mail.file(share.message, part)
    files = [new File([blob], displayName(name) || 'file', { type })]
  }
  const s = useStore.getState()
  const key = conversationKeyOfChat(s, chat.id)
  if (!key) throw new Error('This chat is not here any more')
  if ('text' in share && share.text.trim())
    s.setDraft(key, addToDraft(s.drafts[key]?.text, share.text))
  s.openChat(chat.id)
  s.dropFiles(key, files, chat.id)
}

/** Opens the composer of the mail part with a chat message in it. */
export async function mailMessage(message: Message): Promise<void> {
  const { startMail, showToast } = useStore.getState()
  const media = message.attachments.filter((a) => !a.state && !a.url.startsWith('blob:'))
  const size = media.reduce((n, a) => n + (a.size ?? 0), 0)
  if (size > MAX_FILES_SIZE)
    return showToast(
      `These files are ${formatFileSize(size)}, and a mail takes at most ${formatFileSize(MAX_FILES_SIZE)}`,
      { tone: 'error' },
    )
  try {
    const files = await Promise.all(
      media.map(async (a) => {
        // A picture can be in the cache without the header that lets a script read it.
        const response = await fetch(srcOf(a), { cache: 'no-store' })
        if (!response.ok) throw new Error('This file could not be fetched')
        return new File([await response.blob()], displayName(a.name) || 'file', { type: a.mime })
      }),
    )
    startMail({ ...messageForMail(message, mailWhen(message.timestamp)), files })
  } catch (error) {
    showToast(errorMessage(error, 'Could not get this file'), { tone: 'error' })
  }
}
