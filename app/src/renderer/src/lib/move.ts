import type { Account, ImportedAccount, Network } from '@/api/types'

/** One account to bring over from another app. */
export interface MoveItem {
  id: string
  network: string
  label?: string
  on: boolean
  /** Atrium has this account already. */
  known: boolean
  result?: 'connected' | 'skipped'
}

const digits = (s: string | undefined): string => (s ?? '').replace(/\D/g, '').replace(/^0+/, '')
const plain = (s: string | undefined): string => (s ?? '').trim().toLowerCase().replace(/^@/, '')

/** Whether an account of another app is one that Atrium already has. */
export function isKnown(item: ImportedAccount, accounts: Account[]): boolean {
  return accounts.some((a) => {
    if (a.network !== item.network) return false
    const phone = digits(item.phone)
    if (phone.length >= 8 && digits(a.handle) === phone) return true
    const mine = [plain(a.handle), plain(a.display_name)].filter(Boolean)
    // A name alone can be shared by a work and a private account, so only a username counts.
    return !!item.username && mine.includes(plain(item.username))
  })
}

/** Splits what was found into what Atrium can connect and the names of the rest. */
export function moveList(
  found: ImportedAccount[],
  networks: Record<string, Network>,
  accounts: Account[],
): { items: MoveItem[]; missing: string[] } {
  const items: MoveItem[] = []
  const missing = new Set<string>()
  found.forEach((f, i) => {
    const network = networks[f.network]
    if (network?.status !== 'available') {
      missing.add(network?.name ?? (f.name || f.network))
      return
    }
    const known = isKnown(f, accounts)
    items.push({ id: `found-${i}`, network: f.network, label: f.label, on: !known, known })
  })
  return { items, missing: [...missing] }
}
