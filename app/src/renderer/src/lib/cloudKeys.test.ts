import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '@/api/client'

const state = {
  health: { always_on: true } as { always_on: boolean } | null,
  prefs: { aiUrl: 'https://api.openai.com/v1', aiModel: 'm', transcribeModel: 'w' },
}
const keys = vi.fn(async () => ({ giphy: true, ai: true, ai_url: 'https://ai.example/v1' }))
const client = {
  health: vi.fn(async () => ({ always_on: true })),
  keys,
  setKey: vi.fn(async () => ({ giphy: false, ai: false, ai_url: '' })),
  gifs: vi.fn(async () => []),
  aiChat: vi.fn(async () => ({ text: 'from the cloud' })),
}
vi.mock('@/api/session', () => ({ getClient: () => client }))
vi.mock('@/store', () => ({ useStore: { getState: () => state } }))

const { inCloud, lookInCloud, saveInCloud, useCloudKeys } = await import('./cloudKeys')
const { askAi } = await import('./ai')
const { hasSecret, searchGifs } = await import('./helper')

const bridge = {
  hasSecret: vi.fn(async () => false),
  searchGifs: vi.fn(async () => []),
  aiChat: vi.fn(async () => 'from here'),
}

beforeEach(async () => {
  vi.clearAllMocks()
  vi.stubGlobal('window', { atrium: bridge })
  state.health = { always_on: true }
  state.prefs.aiUrl = 'https://api.openai.com/v1'
  await lookInCloud(true)
})

describe('keys in the cloud', () => {
  it('are used on a computer that has none', async () => {
    expect(await hasSecret('giphy')).toBe(true)
    await searchGifs('cat')
    expect(client.gifs).toHaveBeenCalledWith('cat')
    expect(bridge.searchGifs).not.toHaveBeenCalled()
    expect(await askAi('a', 'b')).toBe('from the cloud')
  })

  it('leave a model on the computer itself alone', async () => {
    state.prefs.aiUrl = 'http://localhost:11434/v1'
    expect(await askAi('a', 'b')).toBe('from here')
    expect(client.aiChat).not.toHaveBeenCalled()
  })

  it('are not looked for when the chats come from a computer', async () => {
    state.health = { always_on: false }
    keys.mockClear()
    expect((await lookInCloud(true)).where).toBe('computer')
    expect(keys).not.toHaveBeenCalled()
    await searchGifs('cat')
    expect(bridge.searchGifs).toHaveBeenCalled()
  })

  it('tells an older cloud from one that does not answer', async () => {
    keys.mockRejectedValueOnce(new ApiError(503, 'offline', 'x'))
    expect(await lookInCloud(true)).toMatchObject({ where: 'away', keys: { giphy: true } })
    keys.mockRejectedValueOnce(new ApiError(403, 'only_on_computer', 'x'))
    expect(await lookInCloud(true)).toEqual({ where: 'old', keys: null })
    expect(await inCloud('giphy')).toBe(false)
  })

  it('are gone at once after they are removed', async () => {
    await saveInCloud('giphy', { value: '' })
    expect(useCloudKeys.getState().keys?.giphy).toBe(false)
    expect(await inCloud('giphy')).toBe(false)
  })
})
