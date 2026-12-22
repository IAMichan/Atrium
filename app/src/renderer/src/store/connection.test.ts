import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AtriumClient } from '@/api/http'
import { setClient } from '@/api/session'
import type { Chat, ChatFilter } from '@/api/types'

// The store reads these while it is created, and these tests run without a browser.
vi.stubGlobal('location', { search: '' })
vi.stubGlobal('window', globalThis)
vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} })
vi.stubGlobal('document', { hasFocus: () => true })
const { useStore } = await import('./index')

const TOTAL = 3100
const PAGE = 200

function chat(n: number): Chat {
  return { id: `c${n}`, title: `Chat ${n}`, archived: false } as Chat
}

/** A core with more chats than the first pages hold. */
function fakeClient(onPage: (offset: number) => void = () => {}): AtriumClient {
  const none = async (): Promise<never[]> => []
  return {
    networks: none,
    accounts: none,
    contacts: none,
    suggestions: none,
    labels: none,
    reminders: none,
    scheduled: none,
    agentRequests: none,
    health: async () => ({}),
    chats: async ({ filter, cursor }: { filter: ChatFilter; cursor?: string }) => {
      if (filter !== 'inbox') return { chats: [] }
      const offset = Number(cursor ?? 0)
      onPage(offset)
      const size = Math.min(PAGE, TOTAL - offset)
      const next = offset + size
      return {
        chats: Array.from({ length: size }, (_, i) => chat(offset + i)),
        next_cursor: next < TOTAL ? String(next) : undefined,
      }
    },
  } as unknown as AtriumClient
}

const initial = useStore.getState()

beforeEach(() => {
  vi.stubGlobal('requestAnimationFrame', () => 0)
  useStore.setState({ ...initial, chats: {}, loaded: false }, true)
})

describe('loadAll', () => {
  it('loads every chat, however many there are', async () => {
    setClient(fakeClient())
    await useStore.getState().loadAll()
    expect(useStore.getState().loadError).toBeNull()
    expect(Object.keys(useStore.getState().chats)).toHaveLength(TOTAL)
  })

  it('shows the first pages before the rest has arrived', async () => {
    const shownAt: boolean[] = []
    setClient(fakeClient((offset) => offset === 600 && shownAt.push(useStore.getState().loaded)))
    await useStore.getState().loadAll()
    expect(shownAt).toEqual([true])
  })

  it('shows the chats while the networks are still starting', async () => {
    let started = (): void => {}
    const networks = new Promise<never[]>((resolve) => (started = () => resolve([])))
    setClient({ ...fakeClient(), networks: () => networks } as AtriumClient)
    const load = useStore.getState().loadAll()
    await vi.waitFor(() => expect(Object.keys(useStore.getState().chats)).toHaveLength(TOTAL))
    expect(useStore.getState().loaded).toBe(true)
    started()
    await load
    expect(useStore.getState().loadError).toBeNull()
  })

  it('keeps an update that arrives while the rest loads', async () => {
    const renamed = { ...chat(3000), title: 'Renamed' }
    setClient(
      fakeClient((offset) => {
        if (offset === 800) {
          useStore.getState().handleEvent({ type: 'chat.updated', data: renamed } as never)
        }
      }),
    )
    await useStore.getState().loadAll()
    expect(useStore.getState().chats.c3000?.title).toBe('Renamed')
  })

  it('replaces the list in one go when it was already on screen', async () => {
    setClient(fakeClient())
    await useStore.getState().loadAll()
    let fewest = TOTAL
    const stop = useStore.subscribe((s) => {
      fewest = Math.min(fewest, Object.keys(s.chats).length)
    })
    await useStore.getState().loadAll()
    stop()
    expect(fewest).toBe(TOTAL)
  })
})
