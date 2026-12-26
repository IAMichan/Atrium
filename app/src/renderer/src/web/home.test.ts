import { describe, expect, it, vi } from 'vitest'

vi.mock('@/store', () => ({ useStore: { getState: () => ({}) } }))
vi.mock('./account', () => ({ computers: vi.fn() }))
vi.mock('./runtime', () => ({ sessionEnded: vi.fn() }))
vi.mock('./tunnel', () => ({ Tunnel: class {} }))
const { best, isForHome, Home } = await import('./home')
const { useHome } = await import('@/lib/home')

describe('where mail comes from', () => {
  it('only takes mail and the window to the computer', () => {
    for (const path of [
      '/v1/mail/mailboxes',
      '/v1/mail/messages?q=a',
      '/v1/web',
      '/v1/web/window/ai',
    ])
      expect(isForHome(path), path).toBe(true)
    for (const path of ['/v1/chats', '/v1/media/a', '/v1/webhost/poll', '/v1/search?q=/v1/mail/'])
      expect(isForHome(path), path).toBe(false)
  })
  it('takes the computer that shows mail', () => {
    const at = (id: string, mail: 'here' | 'off' | 'old' | 'away') => ({ id, mail })
    expect(best([at('a', 'away'), at('b', 'off'), at('c', 'here'), at('d', 'here')])?.id).toBe('c')
    expect(best([at('a', 'away'), at('b', 'old'), at('c', 'off')])?.id).toBe('c')
    expect(best([])).toBeNull()
  })
})

describe('asking the computer for mail', () => {
  const flush = () => vi.advanceTimersByTimeAsync(0)
  it('looks often while it waits, and keeps an older computer apart', async () => {
    vi.useFakeTimers()
    vi.stubGlobal('document', { visibilityState: 'visible', addEventListener: () => undefined })
    let info: Record<string, unknown> = { window: true, mail: false }
    const looks = vi.fn()
    const tunnel = {
      host: 'desk',
      fetch: async (path: string) => {
        if (path === '/v1/health') return new Response('{"always_on":false}')
        looks()
        return new Response(JSON.stringify(info))
      },
    }
    const home = new Home({} as never, tunnel as never)
    await home.look()
    expect(useHome.getState()).toMatchObject({ mail: 'off', ask: null })

    info = { ...info, mail_ask: 'none' }
    await home.look()
    expect(useHome.getState().ask).toBe('none')

    info = { ...info, mail_ask: 'waiting' }
    useHome.setState({ ask: 'waiting' }) // what the button does
    await flush()
    looks.mockClear()
    await vi.advanceTimersByTimeAsync(3000)
    expect(looks).toHaveBeenCalledTimes(1)

    info = { ...info, mail_ask: 'denied' }
    await vi.advanceTimersByTimeAsync(3000)
    expect(useHome.getState()).toMatchObject({ mail: 'off', ask: 'denied' })
    looks.mockClear()
    await vi.advanceTimersByTimeAsync(3000)
    expect(looks).not.toHaveBeenCalled()
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })
})
