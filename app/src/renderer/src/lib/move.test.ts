import { describe, expect, it } from 'vitest'
import type { Account, Network } from '@/api/types'
import { moveList } from './move'

const net = (id: string, status: Network['status'] = 'available'): Network => ({
  id,
  name: id.toUpperCase(),
  letter: 'X',
  color: '#000000',
  status,
  login_flows: [],
})
const networks = {
  whatsapp: net('whatsapp'),
  slack: net('slack'),
  signal: net('signal', 'planned'),
}
const account = (network: string, handle: string, display_name = ''): Account =>
  ({ id: handle, network, handle, display_name, state: 'connected' }) as Account

describe('moveList', () => {
  it('leaves out what Atrium cannot connect, and names it once', () => {
    const { items, missing } = moveList(
      [
        { network: 'whatsapp', name: 'WhatsApp', label: 'Ann' },
        { network: 'signal', name: 'Signal' },
        { network: 'signal', name: 'Signal' },
        { network: '', name: 'iMessage' },
      ],
      networks,
      [],
    )
    expect(items).toEqual([
      { id: 'found-0', network: 'whatsapp', label: 'Ann', on: true, known: false },
    ])
    expect(missing).toEqual(['SIGNAL', 'iMessage'])
  })

  it('recognises accounts that are already here, but not by name alone', () => {
    const here = [account('whatsapp', '+31 6 1234 5678'), account('slack', 'ann', 'Ann Lee')]
    const { items } = moveList(
      [
        { network: 'whatsapp', name: '', phone: '+31612345678' },
        { network: 'whatsapp', name: '', phone: '+31600000000' },
        { network: 'slack', name: '', username: '@Ann' },
        { network: 'slack', name: '', label: 'Ann Lee' },
      ],
      networks,
      here,
    )
    expect(items.map((i) => i.on)).toEqual([false, true, false, true])
  })
})
