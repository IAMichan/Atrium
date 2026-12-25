import type { Chat, ChatKind, Message, NewReaction, ReactionPreview } from '@/api/types'
import { displayName } from './files'
import { tcore, td } from './i18n'
import { isOneEmoji } from './quick'

function attachment(message: Message): string {
  const [a] = message.attachments
  if (!a) return 'New message'
  const text = message.text.replace(/\s+/g, ' ').trim()
  if (a.kind === 'sticker') return `🙂 ${text || 'Sticker'}`
  if (a.gif) return `🎞️ ${text || 'GIF'}`
  if (a.kind === 'image') {
    const n = message.attachments.length
    const photos = n > 1 && message.attachments.every((x) => x.kind === 'image')
    return `📷 ${text || (photos ? `${n} photos` : 'Photo')}`
  }
  if (a.kind === 'video') return `🎥 ${text || 'Video'}`
  if (a.voice) {
    const s = Math.floor((a.duration_ms ?? 0) / 1000)
    const long = s > 0 ? ` (${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')})` : ''
    const voice = 'Voice message'
    return `🎤 ${text || voice + long}`
  }
  if (a.kind === 'audio') return `🎵 ${text || 'Audio'}`
  return `📎 ${text || displayName(a.name) || 'File'}`
}

/** A message in one line, also when it has no text. core/internal/push says the same in a browser. */
export function summary(message: Message, preview: boolean): string {
  if (message.call) return `📞 ${td(message.text)}`
  if (!preview) return 'New message'
  if (message.poll) return `📊 ${message.poll.question}`
  if (message.location) return `📍 ${message.location.name || 'Location'}`
  if (message.contacts?.[0]) return `👤 ${message.contacts[0].name || 'Contact'}`
  if (message.attachments.length > 0) return attachment(message)
  return tcore(message.text.replace(/\s+/g, ' ').trim()) || 'New message'
}

/** The address of the photo or sticker of a message, when it is here already. */
export function sentPhoto(message: Message): string | undefined {
  if (message.kind === 'view_once') return undefined
  return message.attachments.find(
    (a) => (a.kind === 'image' || a.kind === 'sticker') && a.url && !a.state,
  )?.url
}

/**
 * The title of a notification: the chat, how many messages, and the way it came in, such as
 * "Sanne (3) · WhatsApp · Work". A long name is cut, so that the network still shows.
 */
export function notificationTitle(chat: Chat, via: string, count = 1, word = ''): string {
  const signs = [...displayName(chat.title).trim()]
  const name = signs.length > 50 ? `${signs.slice(0, 50).join('')}…` : signs.join('')
  return [count > 1 ? `${name} (${count})` : name, via, word].filter(Boolean).join(' · ')
}

/** Who wrote a line in a notification. */
export interface Writer {
  id: string
  name: string
  /** It writes as the chat itself, so the title says it already. */
  isChat: boolean
}

/** Who wrote a message, for a chat where the title does not tell. */
export function writerOf(message: Message, chat: Chat): Writer | undefined {
  const name = displayName(message.sender.name).trim()
  if (chat.kind === 'dm' || !name) return undefined
  return { id: message.sender.id, name, isChat: name === displayName(chat.title).trim() }
}

/** The body of a notification. In a group it starts with who wrote, since the title is the group. */
export function notificationText(message: Message, chat: Chat, preview: boolean): string {
  const text = summary(message, preview)
  const writer = writerOf(message, chat)
  return writer && !writer.isChat ? `${writer.name}: ${text}` : text
}

/** The body of the notification about a reaction to your message. */
export function reactionText(reaction: NewReaction, chat: Chat, preview: boolean): string {
  const name = chat.kind === 'dm' ? '' : displayName(reaction.name).trim()
  const text = reaction.message.text.replace(/\s+/g, ' ').trim()
  // Some networks have emoji of their own, which come in as a name or an address.
  const emoji = isOneEmoji(reaction.key) ? `${reaction.key} ` : ''
  const what = preview && text ? `Reacted to “${text}”` : 'Reacted to your message'
  return `${name && `${name}: `}${preview ? emoji : ''}${what}`
}

/** The line of a chat in the list when a reaction is the last thing that happened. */
export function reactionLine(reaction: ReactionPreview, kind: ChatKind): string {
  const text = tcore(reaction.text.replace(/\s+/g, ' ').trim())
  const emoji = isOneEmoji(reaction.key) ? `${reaction.key} ` : ''
  if (reaction.is_me)
    return `${emoji}${text ? `You reacted to “${text}”` : 'You reacted to a message'}`
  const name = kind === 'dm' ? '' : (displayName(reaction.sender_name).trim().split(' ')[0] ?? '')
  return `${name && `${name}: `}${emoji}${text ? `Reacted to “${text}”` : 'Reacted to a message'}`
}
