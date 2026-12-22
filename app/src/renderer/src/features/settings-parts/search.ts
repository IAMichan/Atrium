import type { SettingsSection } from '@/store/types'
import type { SettingEntry } from './kit'

const fold = (v: string): string =>
  v
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()

/** Every word of the query starts a word of the text, or the query is somewhere in it. */
const found = (query: string, text: string): boolean => {
  const words = text.split(/[^\p{L}\p{N}]+/u)
  return (
    text.includes(query) ||
    query.split(/\s+/).every((q) => words.some((word) => word.startsWith(q)))
  )
}

/** Settings that match, best first: by title, then by other words for it, then by page. */
export function searchSettings(
  entries: SettingEntry[],
  query: string,
  sections: Record<SettingsSection, string>,
): SettingEntry[] {
  const q = fold(query.trim())
  if (!q) return []
  const rank = (e: SettingEntry): number => {
    const title = fold(e.title)
    if (title.startsWith(q)) return 0
    if (found(q, title)) return 1
    const more = `${title} ${fold(e.words ?? '')}`
    if (found(q, more)) return 2
    return found(q, `${more} ${fold(sections[e.section])}`) ? 3 : 4
  }
  return entries
    .map((entry) => ({ entry, rank: rank(entry) }))
    .filter((r) => r.rank < 4)
    .sort((a, b) => a.rank - b.rank)
    .map((r) => r.entry)
}
