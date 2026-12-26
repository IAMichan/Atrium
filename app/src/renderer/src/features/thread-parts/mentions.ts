import type { Mention } from '@/api/types'

/** Who was picked in each conversation. The field forgets it when you go to another chat. */
const picked = new Map<string, Mention[]>()

/** The mentions that still stand in the text. */
export const mentionsIn = (text: string, mentions: Mention[]): Mention[] =>
  mentions.filter((m) => text.includes(`@${m.name}`))

export function keepMentions(key: string, mentions: Mention[]): void {
  if (mentions.length > 0) picked.set(key, mentions)
}

/** The mentions of a draft that comes back in the field. */
export const mentionsOfDraft = (key: string, text: string): Mention[] =>
  mentionsIn(text, picked.get(key) ?? [])
