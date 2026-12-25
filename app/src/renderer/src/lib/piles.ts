/**
 * What each chat gave a notification about since it was last read. A chat has one notification: a
 * new message comes on top of the ones before it. core/internal/push does the same for browsers.
 */
const LINES = 4
const OLDER = 80

interface Pile {
  lines: { id: string; text: string; photo?: string }[]
  count: number
}

const piles = new Map<string, Pile>()

const short = (text: string, max: number): string => {
  const signs = [...text]
  return signs.length > max ? `${signs.slice(0, max).join('')}…` : text
}

export function pileUp(chatId: string, id: string, text: string, photo?: string): number {
  const pile = piles.get(chatId) ?? { lines: [], count: 0 }
  pile.lines = [{ id, text, photo }, ...pile.lines].slice(0, LINES)
  pile.count += 1
  piles.set(chatId, pile)
  return pile.count
}

/** The lines of a chat, the newest first, below `top` when that is given. */
export function pileText(chatId: string, top?: string): string {
  const lines = piles.get(chatId)?.lines.map((l) => l.text) ?? []
  return (top === undefined ? lines : [top, ...lines])
    .slice(0, LINES)
    .map((text, i) => short(text, i === 0 ? 300 : OLDER))
    .join('\n')
}

/** The newest photo in those lines. */
export const pilePhoto = (chatId: string): string | undefined =>
  piles.get(chatId)?.lines.find((l) => l.photo)?.photo

/** A message was edited, or taken back when there is no text. */
export function amendPile(chatId: string, id: string, text: string | null): void {
  const pile = piles.get(chatId)
  const line = pile?.lines.find((l) => l.id === id)
  if (!pile || !line) return
  if (text !== null) line.text = text
  else {
    pile.lines = pile.lines.filter((l) => l !== line)
    pile.count -= 1
    if (pile.count <= 0) piles.delete(chatId)
  }
}

export const dropPile = (chatId: string): boolean => piles.delete(chatId)
