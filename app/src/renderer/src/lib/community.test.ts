import { describe, expect, it } from 'vitest'
import type { Chat } from '@/api/types'
import { chat } from '@/testing/fixtures'
import { communitiesOf } from './community'
import { buildConversations, filterConversations } from './merge'

const NOW = 1_000_000_000
const club = { id: 'cclub', name: 'Club', avatar_url: '/v1/media/club' }
const street = { id: 'cstreet', name: 'Street' }

const group = (id: string, patch: Partial<Chat>): Chat =>
  chat(id, { kind: 'group', in_community: club, community: 'Club', ...patch })

const chats = [
  group('football', { last_activity_at: 300, unread_count: 2 }),
  // The announcements have the name of the community, so they do not repeat it.
  group('news', { last_activity_at: 100, community: undefined, title: 'Club' }),
  group('old', { last_activity_at: 50, unread_count: 4, archived: true }),
  group('loud', { last_activity_at: 200, unread_count: 9, muted_until: -1 }),
  group('party', { last_activity_at: 400, in_community: street, community: 'Street' }),
  chat('other', { kind: 'group', last_activity_at: 500, unread_count: 1 }),
]
const all = buildConversations(chats, {}, NOW)

describe('communitiesOf', () => {
  it('counts the groups and what is new in them', () => {
    expect(communitiesOf(all)).toEqual([
      { ...street, groups: 1, unread: 0, lastActivityAt: 400 },
      { ...club, groups: 4, unread: 1, lastActivityAt: 300 },
    ])
  })
})

describe('the list of one community', () => {
  it('has every group, archived ones too, with the announcements first', () => {
    const list = filterConversations(all, {
      tab: 'all',
      network: null,
      label: null,
      community: club.id,
      hidden: ['whatsapp:me'],
      labels: {},
      drafts: {},
      now: NOW,
    })
    expect(list.map((c) => c.key)).toEqual(['chat:news', 'chat:football', 'chat:loud', 'chat:old'])
  })
})
