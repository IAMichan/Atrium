import type { Message, NetworkID } from '@/api/types'
import { dayDiff, formatDayLabel } from './time'

const GROUP_GAP_MS = 5 * 60_000

export type TimelineItem =
  | { type: 'day'; id: string; label: string }
  | {
      type: 'network'
      id: string
      network: NetworkID
      accountId: string
      dayLabel: string
      newDay: boolean
    }
  | { type: 'unread'; id: string; count: number }
  | { type: 'notice'; id: string; message: Message }
  | {
      type: 'message'
      id: string
      message: Message
      firstInGroup: boolean
      lastInGroup: boolean
      showSender: boolean
      /** The time stands under the message; otherwise it only shows on hover. */
      timeBelow: boolean
    }

export interface TimelineOptions {
  now: number
  /** Show a separator whenever the network changes (merged conversations). */
  separateNetworks: boolean
  /** Chats where incoming messages show the sender's name. */
  groupChatIds: ReadonlySet<string>
  firstUnreadId?: string
  unreadCount?: number
  hideDeleted?: boolean
}

/** Finds the oldest of the last `count` incoming messages. */
export function findFirstUnreadId(messages: Message[], count: number): string | undefined {
  if (count <= 0) return undefined
  let seen = 0
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const m = messages[i] as Message
    if (m.sender.is_me || m.kind === 'system' || m.kind === 'notice') continue
    seen += 1
    if (seen === count) return m.id
  }
  return messages.find((m) => !m.sender.is_me)?.id
}

function sameGroup(prev: Message, next: Message): boolean {
  return (
    prev.chat_id === next.chat_id &&
    prev.sender.id === next.sender.id &&
    prev.sender.is_me === next.sender.is_me &&
    next.timestamp - prev.timestamp < GROUP_GAP_MS
  )
}

/** Flattens messages (oldest first) into separators and grouped message rows. */
export function buildTimeline(messages: Message[], options: TimelineOptions): TimelineItem[] {
  const items: TimelineItem[] = []
  let prev: Message | null = null
  // A notice ends a group but not the day, so the day is tracked apart from `prev`.
  let lastTimestamp: number | null = null
  let lastNetwork: NetworkID | null = null
  let lastAccount: string | null = null
  let lastMessageIndex = -1

  for (const message of messages) {
    if (options.hideDeleted && message.deleted) continue
    // Answers in a thread stay there; the first message shows how many there are.
    if (message.thread_root && message.thread_root !== message.id) continue
    const newDay = lastTimestamp === null || dayDiff(lastTimestamp, message.timestamp) !== 0
    // A merged timeline says where each run of messages came in: network and account.
    const newNetwork =
      options.separateNetworks &&
      (message.network !== lastNetwork || message.account_id !== lastAccount)
    const dayLabel = formatDayLabel(message.timestamp, options.now)

    if (newNetwork) {
      items.push({
        type: 'network',
        id: `net:${message.id}`,
        network: message.network,
        accountId: message.account_id,
        dayLabel,
        newDay,
      })
    } else if (newDay) {
      items.push({ type: 'day', id: `day:${message.id}`, label: dayLabel })
    }
    lastNetwork = message.network
    lastAccount = message.account_id
    lastTimestamp = message.timestamp

    const unreadHere = message.id === options.firstUnreadId && (options.unreadCount ?? 0) > 0
    if (unreadHere) {
      items.push({ type: 'unread', id: 'unread', count: options.unreadCount ?? 0 })
    }

    if (message.kind === 'system' || message.kind === 'notice') {
      items.push({ type: 'notice', id: message.id, message })
      prev = null
      continue
    }

    const grouped = !!prev && !newDay && !newNetwork && !unreadHere && sameGroup(prev, message)
    if (grouped && lastMessageIndex >= 0) {
      const before = items[lastMessageIndex]
      if (before?.type === 'message') before.lastInGroup = false
    }
    lastMessageIndex = items.length
    items.push({
      type: 'message',
      id: message.client_txn_id ?? message.id,
      message,
      firstInGroup: !grouped,
      lastInGroup: true,
      timeBelow: true,
      showSender: !grouped && !message.sender.is_me && options.groupChatIds.has(message.chat_id),
    })
    prev = message
  }
  // A time stands under a message only when the conversation pauses after it: a pause of
  // five minutes, a day or network change, or the end. Quick back and forth stays calm.
  for (let i = 0; i < items.length; i++) {
    const item = items[i]
    if (item?.type !== 'message') continue
    const next = items[i + 1]
    item.timeBelow =
      item.lastInGroup &&
      (next?.type !== 'message' || next.message.timestamp - item.message.timestamp >= GROUP_GAP_MS)
  }
  return items
}
