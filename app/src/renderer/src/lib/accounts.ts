import type { Account, Chat } from '@/api/types'

/** How an account is named where it has to be told apart from another one: its own name first. */
export function accountLabel(account: Account): string {
  return account.custom_name || account.handle || account.display_name
}

type Accounts = Record<string, Account>

const EMPTY: ReadonlySet<string> = new Set()
const laterCache = new WeakMap<Accounts, ReadonlySet<string>>()

/**
 * The accounts that were added after another account of the same network. The first account of a
 * network keeps the conversations that merge a person's chats of several networks; a chat of a
 * later one stands on its own, so one person written to from two numbers stays two conversations.
 */
export function laterAccounts(accounts: Accounts | undefined): ReadonlySet<string> {
  if (!accounts) return EMPTY
  const known = laterCache.get(accounts)
  if (known) return known
  const sorted = Object.values(accounts).sort(
    (a, b) => (a.created_at ?? 0) - (b.created_at ?? 0) || a.id.localeCompare(b.id),
  )
  const first = new Set<string>()
  const later = new Set<string>()
  for (const a of sorted) {
    if (first.has(a.network)) later.add(a.id)
    else first.add(a.network)
  }
  const out = later.size > 0 ? later : EMPTY
  laterCache.set(accounts, out)
  return out
}

/** The group a direct chat merges into: its contact, and for a later account also that account. */
export function contactGroup(chat: Chat, later: ReadonlySet<string>): string | undefined {
  if (chat.kind !== 'dm' || !chat.contact_id) return undefined
  return later.has(chat.account_id) ? `${chat.contact_id}@${chat.account_id}` : chat.contact_id
}

/** Whether the user has more than one account on the network of this account. */
export function sharesNetwork(accounts: Accounts, account: Account | undefined): boolean {
  if (!account) return false
  let n = 0
  for (const a of Object.values(accounts)) if (a.network === account.network) n += 1
  return n > 1
}

/**
 * The name of the way a chat goes: the network, and the account as well when the user has more
 * than one account there, as in "WhatsApp · Work".
 */
export function viaName(accounts: Accounts, accountId: string, networkName: string): string {
  const account = accounts[accountId]
  return account && sharesNetwork(accounts, account)
    ? `${networkName} · ${accountLabel(account)}`
    : networkName
}

// Colours that tell the accounts of one network apart; dark enough for white text (as the avatar
// colours they are taken from). The first account of a network gets the first one, and so on.
const ACCOUNT_COLORS = ['#1F7F74', '#C2543A', '#3A6E9E', '#8A6D0B', '#6D597A', '#A5566B']

export interface AccountMark {
  label: string
  color: string
}

/**
 * How to show which account a chat is on: its name and a colour of its own. Null when the user
 * has only one account on that network, so there is nothing to tell apart.
 */
export function accountMark(accounts: Accounts, accountId: string): AccountMark | null {
  const account = accounts[accountId]
  if (!account || !sharesNetwork(accounts, account)) return null
  const same = Object.values(accounts)
    .filter((a) => a.network === account.network)
    .sort((a, b) => (a.created_at ?? 0) - (b.created_at ?? 0) || a.id.localeCompare(b.id))
  const index = same.findIndex((a) => a.id === accountId)
  return {
    label: accountLabel(account),
    color: ACCOUNT_COLORS[index % ACCOUNT_COLORS.length] as string,
  }
}
