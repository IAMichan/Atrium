import type { Account, Network } from '@/api/types'
import { networkInfo } from './networks'
import { formatQuiet } from './time'

export type HealthLevel = 'ok' | 'syncing' | 'warn'

export interface HealthLine {
  accountId: string
  level: HealthLevel
  text: string
  /** Offers a Reconnect action. */
  reconnect: boolean
}

export function accountLevel(account: Account): HealthLevel {
  switch (account.state) {
    case 'connected':
      return 'ok'
    case 'connecting':
    case 'backfilling':
      return 'syncing'
    default:
      return 'warn'
  }
}

export function accountStatusText(account: Account, networkName: string, now: number): string {
  switch (account.state) {
    case 'connected':
      return 'Connected'
    case 'connecting':
      return 'Connecting'
    case 'backfilling':
      return 'Syncing history'
    case 'transient_disconnect':
      return account.last_event_at
        ? `${networkName} quiet for ${formatQuiet(now - account.last_event_at)}`
        : `${networkName} disconnected`
    case 'bad_credentials':
      return `${networkName} needs you to sign in again`
    case 'logged_out':
      return `${networkName} was signed out`
    default:
      return `${networkName} status unknown`
  }
}

/** One line per account that needs attention, for the inbox footer. */
export function healthLines(
  accounts: Account[],
  networks: Record<string, Network>,
  now: number,
): HealthLine[] {
  return accounts
    .filter((a) => accountLevel(a) !== 'ok')
    .map((a) => {
      const name = networkInfo(networks, a.network).name
      const level = accountLevel(a)
      return {
        accountId: a.id,
        level,
        text:
          level === 'syncing'
            ? `${name}: ${accountStatusText(a, name, now).toLowerCase()}…`
            : accountStatusText(a, name, now),
        reconnect: level === 'warn',
      }
    })
}
