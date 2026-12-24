import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

vi.stubGlobal('location', { search: '' })
vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined })
vi.stubGlobal('window', { addEventListener: () => undefined, location: { search: '' } })
vi.stubGlobal('document', {
  documentElement: { dataset: {}, style: {} },
  addEventListener: vi.fn(),
})

const { useCloudKeys } = await import('@/lib/cloudKeys')
const { SecretRow } = await import('./Extras')

type State = ReturnType<typeof useCloudKeys.getInitialState>

/** The server renderer reads the first state of a store. */
function show(state: State, address?: string): string {
  Object.assign(useCloudKeys.getInitialState(), state)
  return renderToStaticMarkup(
    createElement(SecretRow, { id: 'k', name: 'ai', title: 'AI key', hint: 'h', address }),
  )
}
const cloud: State = { where: 'cloud', keys: { giphy: false, ai: true, ai_url: 'https://a.b/v1' } }

describe('where a key is', () => {
  it('says that it is in the cloud, except for a model on this computer', () => {
    expect(show(cloud, 'https://a.b/v1')).toContain('for all your devices')
    expect(show(cloud, 'http://localhost:1/v1')).not.toContain('for all your devices')
  })

  it('says when the cloud is older or away', () => {
    expect(show({ where: 'old', keys: null })).toContain('older version')
    expect(show({ where: 'away', keys: cloud.keys })).toContain('cannot be reached')
  })
})
