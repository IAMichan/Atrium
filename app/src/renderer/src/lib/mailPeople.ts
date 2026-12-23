import type { Contact } from '@/api/types'
import { isEmail } from './mail'

/**
 * Which person in the chats an email address belongs to. Some networks know it; for the others the
 * person says it once, and that stays on this computer.
 */
const KEY = 'atrium.mail.people'

function links(): Record<string, string[]> {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}')
    if (!raw || typeof raw !== 'object') return {}
    return Object.fromEntries(
      Object.entries(raw).filter((e): e is [string, string[]] => Array.isArray(e[1])),
    )
  } catch {
    return {}
  }
}

export const isLinked = (email: string): boolean => !!links()[email.toLowerCase()]?.length

/** Remembers that an address belongs to a contact; null forgets every link of the address. */
export function linkPerson(email: string, contact: string | null): void {
  const key = email.toLowerCase()
  const { [key]: old = [], ...rest } = links()
  const next = contact ? { ...rest, [key]: [...new Set([...old, contact])] } : rest
  try {
    localStorage.setItem(KEY, JSON.stringify(next))
  } catch {
    // Storage may be unavailable; then it asks again.
  }
}

/** The contacts with this address: one for each network when they are not merged. */
export function contactsOf(email: string, contacts: readonly Contact[]): Contact[] {
  const key = email.toLowerCase()
  const own = links()[key] ?? []
  return contacts.filter(
    (c) =>
      own.includes(c.id) ||
      c.identities.some((i) =>
        [i.handle, i.remote_id].some((v) => v && isEmail(v) && v.toLowerCase() === key),
      ),
  )
}

const same = (name: string): string =>
  name
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()

/** With more people of one name than this, the name says nothing. */
const MAX_SAME = 5

/** Contacts with this full name. A first name alone says nothing. */
export function sameNameContacts(
  name: string | undefined,
  contacts: readonly Contact[],
): Contact[] {
  const wanted = same(name ?? '')
  if (!wanted.includes(' ')) return []
  const found = contacts.filter((c) => same(c.display_name) === wanted)
  return found.length > MAX_SAME ? [] : found
}
