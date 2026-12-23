import type { Chat, Message } from '@/api/types'
import { contactGroup, laterAccounts } from '@/lib/accounts'
import {
  buildConversations,
  conversationKey,
  filterConversations,
  type Conversation,
  type InboxFilter,
} from '@/lib/merge'
import type { AppState } from './types'

export function allConversations(state: AppState, now: number): Conversation[] {
  return buildConversations(Object.values(state.chats), state.contacts, now, state.accounts)
}

let direct:
  | { chats: AppState['chats']; later: ReadonlySet<string>; byContact: Map<string, Chat[]> }
  | undefined

/** Direct chats per contact group (see contactGroup), made once for each version of the chat list. */
function directChats(chats: AppState['chats'], later: ReadonlySet<string>): Map<string, Chat[]> {
  if (direct?.chats === chats && direct.later === later) return direct.byContact
  const byContact = new Map<string, Chat[]>()
  for (const id in chats) {
    const chat = chats[id] as Chat
    const group = contactGroup(chat, later)
    if (!group) continue
    const list = byContact.get(group)
    if (list) list.push(chat)
    else byContact.set(group, [chat])
  }
  direct = { chats, later, byContact }
  return byContact
}

/** The same object as in the inbox list, and the same one again until something in it changes. */
export function conversationByKey(
  state: Pick<AppState, 'chats' | 'contacts' | 'accounts'>,
  key: string,
  now: number,
): Conversation | null {
  const single = state.chats[key.slice(5)]
  const members = key.startsWith('c:')
    ? (directChats(state.chats, laterAccounts(state.accounts)).get(key.slice(2)) ?? [])
    : single
      ? [single]
      : []
  if (members.length === 0) return null
  return buildConversations(members, state.contacts, now, state.accounts)[0] ?? null
}

export function inboxFilter(
  state: Pick<
    AppState,
    'tab' | 'networkFilter' | 'accountFilter' | 'labelFilter' | 'labels' | 'drafts'
  > & { prefs: Pick<AppState['prefs'], 'hiddenAccounts' | 'channelsInInbox'> },
  now: number,
): InboxFilter {
  return {
    tab: state.tab,
    network: state.networkFilter,
    account: state.accountFilter,
    label: state.labelFilter,
    hidden: state.prefs.hiddenAccounts,
    channelsInInbox: state.prefs.channelsInInbox,
    labels: state.labels,
    drafts: state.drafts,
    now,
  }
}

export function visibleConversations(state: AppState, now: number): Conversation[] {
  return filterConversations(allConversations(state, now), inboxFilter(state, now))
}

export function conversationKeyOfChat(state: AppState, chatId: string): string | null {
  const chat = state.chats[chatId]
  if (!chat) return null
  return conversationKey(chat, laterAccounts(state.accounts))
}

/** Messages of several chats merged into one oldest-first timeline. */
export function mergeTimeline(lists: Array<Message[] | undefined>): Message[] {
  const merged = lists.flatMap((list) => list ?? [])
  return merged.length > 1
    ? merged.sort((a, b) => a.timestamp - b.timestamp || a.id.localeCompare(b.id))
    : merged
}
