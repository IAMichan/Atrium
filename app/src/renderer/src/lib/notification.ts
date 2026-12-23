import type { Chat, Message } from '@/api/types'
import { displayName } from './files'

function summary(message: Message, preview: boolean): string {
  if (!preview) return 'New message'
  if (message.text) return message.text
  if (message.poll) return `Poll: ${message.poll.question}`
  if (message.location) return 'Shared a location'
  if (message.attachments[0]?.voice) return 'Voice message'
  return message.attachments.length > 0 ? 'Sent an attachment' : 'New message'
}

/** The body of a notification. In a group it starts with who wrote, since the title is the group. */
export function notificationText(message: Message, chat: Chat, preview: boolean): string {
  const text = summary(message, preview)
  const sender = displayName(message.sender.name).trim()
  // In a direct chat, and in a channel that writes as itself, the title is the sender already.
  if (chat.kind === 'dm' || !sender || sender === displayName(chat.title).trim()) return text
  return `${sender}: ${text}`
}
