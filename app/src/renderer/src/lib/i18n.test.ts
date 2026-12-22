import { afterEach, describe, expect, it, vi } from 'vitest'

async function inDutch() {
  vi.resetModules()
  vi.stubGlobal('localStorage', { getItem: () => '{"uiLanguage":"nl"}' })
  return import('./i18n')
}

afterEach(() => vi.unstubAllGlobals())

describe('texts from the core', () => {
  it('translates what the core wrote and leaves the words of a person alone', async () => {
    const { tcore, td } = await inDutch()
    expect(tcore('Voice message')).toBe('Spraakbericht')
    expect(tcore('View-once message')).toBe('Eenmalig bericht')
    expect(tcore('Search')).toBe('Search')
    expect(td('Noor sent message history to Kai (12 messages), starting 3 May.')).toBe(
      'Noor deelde 12 eerdere berichten met Kai, vanaf 3 May.',
    )
  })
})
