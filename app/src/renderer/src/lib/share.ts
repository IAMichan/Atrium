import type { MailAttachment, MailBody } from '@/api/mail'
import type { Message } from '@/api/types'
import { personName } from './mail'

/** From a mail to a chat and back. Only texts: whatever they end up in, a person sends it. */

/** What goes to a chat: text or one file of a mail, or what came from another program. */
export type MailShare =
  | { text: string }
  | { files: File[]; text: string }
  | { message: string; file: Pick<MailAttachment, 'part' | 'name' | 'type' | 'size'> }

/** Far more than any network takes; the message field says when it is too long. */
const MAX_TEXT = 50_000

/** The text of a mail for the message field of a chat: who, when, about what, and the words. */
export function mailForChat(m: MailBody, when: string, part?: string): string {
  const text = (part ?? m.text ?? '').replace(/\r\n?/g, '\n').trim().slice(0, MAX_TEXT)
  const head = [`${personName(m.from)}, ${when}`, m.subject.trim()].filter(Boolean).join('\n')
  return text ? `${head}\n\n${text}` : head
}

/** Below what was already in the message field: nobody loses a half-written message. */
export const addToDraft = (draft: string | undefined, text: string): string =>
  draft?.trim() ? `${draft.trimEnd()}\n\n${text}` : text

/** What a mail starts with when it is made of a chat message. Your own words need no quote. */
export function messageForMail(
  m: Pick<Message, 'text' | 'sender'>,
  when: string,
): { subject: string; text: string } {
  const text = m.text.trim()
  if (m.sender.is_me) return { subject: '', text }
  const quote = text
    .split('\n')
    .map((l) => (l ? `> ${l}` : '>'))
    .join('\n')
  return {
    subject: `Message from ${m.sender.name}`,
    text: text ? `\n\n${`On ${when}, ${m.sender.name} wrote:`}\n${quote}\n` : '',
  }
}
