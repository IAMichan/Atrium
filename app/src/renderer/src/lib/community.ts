import type { Community } from '@/api/types'
import type { Conversation } from './merge'

export interface CommunityRow extends Community {
  groups: number
  /** How many of its groups have something new, without the muted ones. */
  unread: number
  lastActivityAt: number
}

/** The communities that the chats are in, the most recently active one first. */
export function communitiesOf(conversations: readonly Conversation[]): CommunityRow[] {
  const found = new Map<string, CommunityRow>()
  for (const c of conversations) {
    if (!c.inCommunity || c.request) continue
    const row = found.get(c.inCommunity.id) ?? {
      ...c.inCommunity,
      groups: 0,
      unread: 0,
      lastActivityAt: 0,
    }
    row.groups += 1
    if (c.unread > 0 && !c.muted && !c.archived) row.unread += 1
    row.lastActivityAt = Math.max(row.lastActivityAt, c.lastActivityAt)
    found.set(row.id, row)
  }
  return [...found.values()].sort((a, b) => b.lastActivityAt - a.lastActivityAt)
}
