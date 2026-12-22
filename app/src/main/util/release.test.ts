import { describe, expect, it } from 'vitest'
import { pickUpdate, releasesPath } from './release'

const repo = 'https://github.com/o/r'
const release = (tag: string, extra = {}) => ({
  tag_name: tag,
  html_url: `${repo}/releases/tag/${tag}`,
  draft: false,
  ...extra,
})

describe('releasesPath', () => {
  it('only shows betas to someone on a beta', () => {
    expect(releasesPath('0.1.0-beta.1')).toBe('/releases?per_page=10')
    expect(releasesPath('0.1.0')).toBe('/releases/latest')
  })
})

describe('pickUpdate', () => {
  it('takes the newest of a list, whatever the order', () => {
    const list = ['v0.1.0-beta.2', 'v0.1.0-beta.10', 'v0.1.0-beta.9'].map((t) => release(t))
    expect(pickUpdate(list, '0.1.0-beta.1', repo)).toMatchObject({
      version: '0.1.0-beta.10',
      url: `${repo}/releases/tag/v0.1.0-beta.10`,
    })
    expect(pickUpdate([...list, release('v0.1.0')], '0.1.0-beta.1', repo)?.version).toBe('0.1.0')
  })

  it('finds nothing when this is the newest', () => {
    expect(pickUpdate([release('v0.1.0-beta.1')], '0.1.0-beta.1', repo)).toBeNull()
    expect(pickUpdate(release('v0.1.0'), '0.1.0', repo)).toBeNull()
    expect(pickUpdate([], '0.1.0-beta.1', repo)).toBeNull()
  })

  it('skips drafts, other repositories and odd answers', () => {
    const list = [
      release('v9.0.0', { draft: true }),
      release('v8.0.0', { html_url: 'https://example.com/v8' }),
      release('banana'),
      null,
      { message: 'x' },
    ]
    expect(pickUpdate(list, '0.1.0-beta.1', repo)).toBeNull()
    expect(pickUpdate(null, '0.1.0', repo)).toBeNull()
  })

  it('gives someone on a stable version only stable versions, never an older one', () => {
    const list = [release('v1.1.0-beta.1'), release('v0.9.0'), release('v1.0.1')]
    expect(pickUpdate(list, '1.0.0', repo)?.version).toBe('1.0.1')
    expect(pickUpdate([release('v0.9.0')], '1.0.0', repo)).toBeNull()
    expect(pickUpdate(release('v2.0.0/../x'), '1.0.0', repo)).toBeNull()
  })

  it('keeps the file sizes of the release', () => {
    const picked = pickUpdate(
      release('v1.0.1', { assets: [{ name: 'latest.yml', size: 300 }, { name: 7 }] }),
      '1.0.0',
      repo,
    )
    expect([...picked!.assets]).toEqual([['latest.yml', 300]])
  })
})
