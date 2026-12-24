import type { Gif } from '@shared/ipc'
import { gifPreview, searchGifs } from './helper'
import { localDb } from './localDb'

/**
 * The GIFs you sent last and the ones you keep. Which they are is in localStorage, so signing out
 * forgets them; the pictures are too large for that and have a database of their own.
 */
export type Shelf = 'recent' | 'favourites'
type Known = Omit<Gif, 'preview' | 'from'>
type Shelves = Record<Shelf, Known[]>

const KEY = 'atrium.gifs'
const LIMITS: Record<Shelf, number> = { recent: 24, favourites: 60 }
const run = localDb('atrium-gifs', 'previews')

const isKnown = (value: unknown): value is Known => {
  const gif = value as Partial<Known> | null
  return (
    typeof gif?.id === 'string' &&
    typeof gif.title === 'string' &&
    typeof gif.width === 'number' &&
    typeof gif.height === 'number'
  )
}

function read(): Shelves {
  try {
    const stored = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<
      Record<Shelf, unknown>
    > | null
    const list = (value: unknown): Known[] => (Array.isArray(value) ? value.filter(isKnown) : [])
    return { recent: list(stored?.recent), favourites: list(stored?.favourites) }
  } catch {
    return { recent: [], favourites: [] }
  }
}

const has = (list: readonly Known[], id: string): boolean => list.some((g) => g.id === id)

async function save(next: Shelves, added?: Gif): Promise<void> {
  try {
    localStorage.setItem(KEY, JSON.stringify(next))
  } catch {
    return // full or blocked: then nothing is kept
  }
  if (added) {
    // You can be faster than the preview.
    const preview = await previewOf(added).catch(() => '')
    if (preview) await run('readwrite', (db) => db.put(preview, added.id))
  }
  const stored = (await run('readonly', (db) => db.getAllKeys())) ?? []
  const now = read()
  for (const id of stored)
    if (!has(now.recent, String(id)) && !has(now.favourites, String(id)))
      await run('readwrite', (db) => db.delete(id))
}

const onTop = (list: Known[], { id, title, width, height }: Gif, shelf: Shelf): Known[] =>
  [{ id, title, width, height }, ...list.filter((g) => g.id !== id)].slice(0, LIMITS[shelf])

/** You sent this one. */
export function noteGif(gif: Gif): Promise<void> {
  const now = read()
  return save({ ...now, recent: onTop(now.recent, gif, 'recent') }, gif)
}

export const isFavourite = (id: string): boolean => has(read().favourites, id)

/** Keeps a GIF, or no longer. Tells which of the two. */
export function toggleFavourite(gif: Gif): boolean {
  const now = read()
  const keep = !has(now.favourites, gif.id)
  const favourites = keep
    ? onTop(now.favourites, gif, 'favourites')
    : now.favourites.filter((g) => g.id !== gif.id)
  void save({ ...now, favourites }, keep ? gif : undefined)
  return keep
}

export async function shelfOf(shelf: Shelf): Promise<Gif[]> {
  const gifs = await Promise.all(
    read()[shelf].map(async (known) => {
      const preview = await run<unknown>(
        'readonly',
        (db) => db.get(known.id) as IDBRequest<unknown>,
      )
      return typeof preview === 'string' ? { ...known, preview } : null
    }),
  )
  return gifs.filter((g) => g !== null)
}

/** The last few answers: going back to a group of GIFs must not ask the computer again. */
const FRESH_MS = 10 * 60_000
const ANSWERS = 12
const answers = new Map<string, { at: number; gifs: Promise<Gif[]> }>()

export function findGifs(query: string): Promise<Gif[]> {
  const known = answers.get(query)
  if (known && Date.now() - known.at < FRESH_MS) return known.gifs
  const gifs = searchGifs(query)
  answers.delete(query)
  answers.set(query, { at: Date.now(), gifs })
  gifs.catch(() => answers.delete(query))
  for (const oldest of answers.keys()) {
    if (answers.size <= ANSWERS) break
    answers.delete(oldest)
  }
  return gifs
}

const AT_ONCE = 6
let loading = 0
const waiting: (() => void)[] = []

/**
 * The preview of a GIF, which stays with it. A few come at once, in the order they were asked for.
 * One that is no longer wanted when its turn comes is not fetched.
 */
export async function previewOf(gif: Gif, wanted = (): boolean => true): Promise<string> {
  if (gif.preview || !gif.from) return gif.preview
  if (loading >= AT_ONCE) await new Promise<void>((resolve) => waiting.push(resolve))
  else loading += 1
  try {
    if (!gif.preview && wanted()) gif.preview = await gifPreview(gif.from)
  } finally {
    const next = waiting.shift()
    if (next) next()
    else loading -= 1
  }
  return gif.preview
}

/** Columns that end at about the same height, in the order of the list. */
export function columnsOf<T extends { width: number; height: number }>(
  items: readonly T[],
  count: number,
): T[][] {
  const columns = Array.from({ length: count }, () => ({ height: 0, items: [] as T[] }))
  for (const item of items) {
    const shortest = columns.reduce((a, b) => (b.height < a.height ? b : a))
    shortest.items.push(item)
    shortest.height += item.height / item.width
  }
  return columns.map((c) => c.items)
}
