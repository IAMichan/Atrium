import type { Attachment, Message } from '@/api/types'
import type { TimelineItem } from './timeline'
import { termsOf, topicsOf } from './topics'

/** One talk in a conversation: a stretch of messages that belong together. */
export interface Moment {
  id: string
  /** Position in the timeline items. */
  index: number
  at: number
  /** What it was about, or what was said first when no topic stands out. */
  title: string
  /** The message that says most, with who said it. */
  preview: string
  /** How many messages, and what else is in it. */
  count: number
  photos: number
  links: number
  files: number
}

const MIN = 60_000
const FEWEST = 6
const MOST = 24
const PREVIEW_LENGTH = 200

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
  return first.voice ? fileGist(first) : fileGist(first) + more
}

/** What a file is, in a word or two. */
export function fileGist(a: Attachment): string {
  if (a.voice) return 'Voice message'
  const names = {
    image: 'Photo',
    video: 'Video',
    audio: 'Audio',
    file: a.name || 'File',
    sticker: 'Sticker',
  }
  return names[a.kind]
}

const who = (m: Message): string => (m.sender.is_me ? 'You' : m.sender.name.split(' ')[0] || '')

type Talk = { index: number; messages: Message[] }

/**
 * How long it is quiet before a new talk starts. That differs per chat: two people who write all
 * day pause ten minutes, a group that wakes up once a week pauses days.
 */
export function pauseOf(gaps: number[]): number {
  const quiet = gaps.filter((g) => g > 2 * MIN).sort((a, b) => a - b)
  // A handful of pauses says nothing about what is usual here.
  const typical = quiet.length < 8 ? 0 : quiet[Math.floor(quiet.length * 0.6)]!
  return Math.min(6 * 60 * MIN, Math.max(20 * MIN, typical))
}

/** Words that come back in most stretches of a chat: they do not tie two of them together. */
function usual(parts: Talk[]): Set<string> {
  const counts = new Map<string, number>()
  for (const { messages } of parts) {
    for (const key of new Set(messages.flatMap((m) => termsOf(m).map((x) => x.key))))
      counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  return new Set([...counts].filter(([, n]) => n > 2 && n > parts.length / 2).map(([key]) => key))
}

const shared = (a: Message[], b: Message[], common: Set<string>): number => {
  const words = new Set(
    a.slice(-8).flatMap((m) => termsOf(m).flatMap((x) => (common.has(x.key) ? [] : x.key))),
  )
  return b.slice(0, 4).filter((m) => termsOf(m).some((x) => words.has(x.key))).length
}

/** Whether someone picks up what was said before the pause: a reply to it, or its words. */
function continues(
  before: Message[],
  after: Message[],
  gap: number,
  pause: number,
  common: Set<string>,
): boolean {
  if (gap > pause * 3 || gap > 12 * 60 * MIN) return false
  const ids = new Set(before.map((m) => m.id))
  return (
    after.slice(0, 3).some((m) => m.reply_to && ids.has(m.reply_to.id)) ||
    shared(before, after, common) >= 2
  )
}

function split(items: TimelineItem[]): Talk[] {
  const rows = items.flatMap((item, index) =>
    item.type === 'message' ? (item.album ?? [item.message]).map((m) => ({ index, m })) : [],
  )
  const gaps = rows.slice(1).map((r, i) => r.m.timestamp - rows[i]!.m.timestamp)
  const pause = pauseOf(gaps)
  const parts: (Talk & { gap: number })[] = []
  rows.forEach(({ index, m }, i) => {
    const gap = i === 0 ? Infinity : gaps[i - 1]!
    if (gap >= pause) parts.push({ index, messages: [m], gap })
    else parts.at(-1)!.messages.push(m)
  })
  const common = usual(parts)
  const talks: (Talk & { gap: number })[] = []
  for (const part of parts) {
    const before = talks.at(-1)
    if (before && continues(before.messages, part.messages, part.gap, pause, common))
      before.messages.push(...part.messages)
    else talks.push({ ...part, messages: [...part.messages] })
  }
  if (talks.length <= FEWEST) return talks
  // A thumbs up of an hour later is no talk: it belongs to what it answers.
  const real: (Talk & { gap: number })[] = []
  for (const talk of talks) {
    const small = talk.messages.length <= 2 && weight(talk) < 2 && talk.gap < 24 * 60 * MIN
    if (small && real.length > 0) real.at(-1)!.messages.push(...talk.messages)
    else real.push(talk)
  }
  if (real.length <= MOST) return real
  const kept = new Set([...real].sort((a, b) => weight(b) - weight(a)).slice(0, MOST))
  return real.filter((talk) => kept.has(talk))
}

/** How much there is to find again: many messages, long ones, links, files, photos, questions. */
function weight({ messages }: Talk): number {
  let sum = Math.log2(1 + messages.length)
  for (const m of messages) {
    if (m.deleted) continue
    const things = m.attachments.length + (m.previews?.length ?? 0) + (m.poll || m.location ? 1 : 0)
    sum += Math.min(1, m.text.length / 160) * 0.8 + things * 0.5 + (/\?/.test(m.text) ? 0.2 : 0)
  }
  return sum
}

/** A link is its title or its site: nobody reads an address. */
function readable(m: Message): string {
  const said = gist(m)
  return said
    .replace(/\b(?:https?:\/\/|www\.)\S+/giu, (address) => {
      const card = m.previews?.find((p) => p.url.startsWith(address) || address.startsWith(p.url))
      if (card?.title) return card.title
      try {
        return new URL(address.startsWith('www') ? `https://${address}` : address).hostname.replace(
          /^www\./,
          '',
        )
      } catch {
        return ''
      }
    })
    .trim()
}

const shorten = (text: string): string =>
  text.length > PREVIEW_LENGTH ? `${text.slice(0, PREVIEW_LENGTH - 1).trimEnd()}…` : text

/** The talks of a chat, each with what it was about. */
export function findMoments(items: TimelineItem[]): Moment[] {
  const talks = split(items)
  const topics = topicsOf(talks.map((talk) => talk.messages))
  return talks.map(({ index, messages }, i) => {
    const first = messages[0]!
    const { words, key } = topics[i]!
    const line = (m: Message): string => {
      const name = who(m)
      return name ? `${name}: ${readable(m)}` : readable(m)
    }
    // Two messages are a question and its answer: those say more than a topic.
    const named = words.length > 0 && messages.length > 2
    const title = words.join(', ')
    // Without a topic the first line is the title, and what followed is worth more than a repeat.
    const second = named ? (key ?? first) : messages.find((m) => m !== first && !m.deleted)
    const live = messages.filter((m) => !m.deleted)
    return {
      id: first.client_txn_id ?? first.id,
      index,
      at: first.timestamp,
      title: named ? title.charAt(0).toUpperCase() + title.slice(1) : shorten(line(first)),
      preview: second ? shorten(line(second)) : '',
      count: messages.length,
      photos: live.reduce(
        (n, m) => n + m.attachments.filter((a) => a.kind === 'image' || a.kind === 'video').length,
        0,
      ),
      links: live.filter((m) => /\bhttps?:\/\//i.test(m.text)).length,
      files: live.reduce((n, m) => n + m.attachments.filter((a) => a.kind === 'file').length, 0),
    }
  })
}
