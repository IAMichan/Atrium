import type { Message } from '@/api/types'
import type { TimelineItem } from './timeline'

/** A place in a conversation worth jumping to: where it picked up again after a pause. */
export interface Moment {
  id: string
  /** Position in the timeline items. */
  index: number
  at: number
  title: string
  /** What was said next, as one text. */
  preview: string
}

const PAUSE_MS = 30 * 60_000
const SHORT_PAUSE_MS = 5 * 60_000
const FEWEST = 6
const MOST = 24
const PREVIEW_LENGTH = 220

/** What a message says in a few words, also when it is not text. */
export function gist(m: Message): string {
  if (m.deleted) return 'Message deleted'
  const text = m.text.replace(/\s+/g, ' ').trim()
  if (text) return text
  if (m.poll) return `Poll: ${m.poll.question}`
  if (m.location) return m.location.name || 'Location'
  if (m.contacts?.length) return 'Contact'
  const first = m.attachments[0]
  if (!first) return 'Message'
  const more = m.attachments.length > 1 ? ` and ${m.attachments.length - 1} more` : ''
  if (first.voice) return 'Voice message'
  const names = {
    image: 'Photo',
    video: 'Video',
    audio: 'Audio',
    file: first.name || 'File',
    sticker: 'Sticker',
  }
  return names[first.kind] + more
}

const who = (m: Message): string => (m.sender.is_me ? 'You' : m.sender.name.split(' ')[0] || '')

/** The longest pauses decide, so a busy chat of years and a short one both get a useful few. */
export function findMoments(items: TimelineItem[]): Moment[] {
  const starts: { index: number; gap: number }[] = []
  let last: number | null = null
  items.forEach((item, index) => {
    if (item.type !== 'message') return
    const { timestamp } = item.message
    const gap = last === null ? Infinity : timestamp - last
    last = timestamp
    if (gap >= SHORT_PAUSE_MS) starts.push({ index, gap })
  })
  starts.sort((a, b) => b.gap - a.gap)
  const long = starts.filter((s) => s.gap >= PAUSE_MS).length
  const chosen = starts
    .slice(0, Math.min(MOST, Math.max(FEWEST, long)))
    .sort((a, b) => a.index - b.index)

  return chosen.map(({ index }, i) => {
    const first = (items[index] as Extract<TimelineItem, { type: 'message' }>).message
    const end = chosen[i + 1]?.index ?? items.length
    let preview = ''
    let speaker = who(first)
    for (let at = index + 1; at < end && preview.length < PREVIEW_LENGTH; at += 1) {
      const item = items[at]
      if (item?.type !== 'message') continue
      const name = who(item.message)
      preview += `${preview ? ' ' : ''}${name && name !== speaker ? `${name}: ` : ''}${gist(item.message)}`
      speaker = name
    }
    const name = who(first)
    return {
      id: first.client_txn_id ?? first.id,
      index,
      at: first.timestamp,
      title: name ? `${name}: ${gist(first)}` : gist(first),
      preview: preview.slice(0, PREVIEW_LENGTH),
    }
  })
}
