import { describe, expect, it } from 'vitest'
import type { SettingsSection } from '@/store/types'
import type { SettingEntry } from './kit'
import { searchSettings } from './search'

const sections = { notifications: 'Notifications', system: 'System' } as Record<
  SettingsSection,
  string
>
const entries: SettingEntry[] = [
  { id: 'preview', section: 'notifications', title: 'Show message text', words: 'hide' },
  { id: 'quiet', section: 'notifications', title: 'Pause notifications', words: 'mute silence' },
  { id: 'sound', section: 'notifications', title: 'Sound for new messages', words: 'tone' },
  { id: 'taal', section: 'system', title: 'Taal van één app', words: 'sound language' },
]
const ids = (q: string): string[] => searchSettings(entries, q, sections).map((e) => e.id)

describe('searchSettings', () => {
  it('finds nothing without a query', () => expect(ids('  ')).toEqual([]))
  it('puts a match in the title before one in the other words', () =>
    expect(ids('sound')).toEqual(['sound', 'taal']))
  it('puts a match in the title before the rest of the page', () =>
    expect(ids('notif')).toEqual(['quiet', 'preview', 'sound']))
  it('combines words from the title, the other words and the page', () =>
    expect(ids('mute notif')).toEqual(['quiet']))
  it('ignores accents and capitals', () => expect(ids('EEN')).toEqual(['taal']))
  it('returns nothing when a word does not match', () => expect(ids('sound xyz')).toEqual([]))
})
