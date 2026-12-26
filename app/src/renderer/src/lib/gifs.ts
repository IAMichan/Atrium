import type { Gif } from '@shared/ipc'
import { gifGroups, gifPreviews as run, type KeptGroup } from './gifPreviews'
import { gifPreview, searchGifs } from './helper'

/**
 * The GIFs you sent last and the ones you keep. Which they are is in localStorage, so signing out
 * forgets them; the pictures are too large for that and have a database of their own.
 */
export type Shelf = 'recent' | 'favourites'
type Known = Omit<Gif, 'preview' | 'from'>
type Shelves = Record<Shelf, Known[]>

const KEY = 'atrium.gifs'
const LIMITS: Record<Shelf, number> = { recent: 24, favourites: 60 }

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

/** A group that was kept longer than this is fetched again, for the next time. */
const RENEW_MS = 60 * 60_000
/** Older than this it is no longer worth showing. */
const OLD_MS = 14 * 24 * 60 * 60_000

/** With `group` it is a group of the picker, not something you typed: only that is kept. */
export function findGifs(query: string, group = false): Promise<Gif[]> {
  const known = answers.get(query)
  if (known && Date.now() - known.at < FRESH_MS) return known.gifs
  return answer(query, group ? groupOf(query) : searchGifs(query))
}

function answer(query: string, gifs: Promise<Gif[]>): Promise<Gif[]> {
  answers.delete(query)
  answers.set(query, { at: Date.now(), gifs })
  gifs.catch(() => {
    if (answers.get(query)?.gifs === gifs) answers.delete(query)
  })
  for (const oldest of answers.keys()) {
    if (answers.size <= ANSWERS) break
    answers.delete(oldest)
  }
  return gifs
}

/** A group shows as it was the last time, with its pictures, so it is there at once. */
async function groupOf(query: string): Promise<Gif[]> {
  const kept = await gifGroups<unknown>('readonly', (db) => db.get(query) as IDBRequest<unknown>)
  const { at, gifs } = (kept ?? {}) as Partial<KeptGroup>
  if (!at || !Array.isArray(gifs) || Date.now() - at > OLD_MS) {
    const found = await searchGifs(query)
    void keepGroup(query, found)
    return found
  }
  // What is on the screen stays there; the new ones are for the next time.
  if (Date.now() - at > RENEW_MS)
    searchGifs(query)
      .then(async (found) => {
        if (await keepGroup(query, found)) void answer(query, Promise.resolve(found))
      })
      .catch(() => undefined)
  return gifs
}

async function keepGroup(query: string, found: Gif[]): Promise<boolean> {
  await Promise.allSettled(found.map((gif) => previewOf(gif)))
  const gifs = found.filter((gif) => gif.preview)
  // The connection broke: next time all of it again.
  if (gifs.length === 0 || gifs.length * 2 < found.length) return false
  await gifGroups('readwrite', (db) => db.put({ at: Date.now(), gifs } satisfies KeptGroup, query))
  return true
}

/** Below what the connection of a browser takes, so a message never waits for GIFs. */
const AT_ONCE = 12

interface Job {
  from: string
  /** Of the tiles that show it: whether they still do. */
  shown: (() => boolean)[]
  /** Fetched also when nothing shows it, after what does. */
  ahead: boolean
  answer: Promise<string>
  resolve: (preview: string | Promise<string>) => void
}
const jobs = new Map<string, Job>()
const waiting: Job[] = []
let loading = 0

/**
 * The preview of a GIF, which stays with it. A few come at once, in the order they were asked for,
 * but first the ones on the screen. One that is no longer wanted when its turn comes is not
 * fetched. Without `wanted` it always is.
 */
export async function previewOf(gif: Gif, wanted?: () => boolean): Promise<string> {
  if (gif.preview || !gif.from) return gif.preview
  let job = jobs.get(gif.from)
  if (!job) {
    let resolve: Job['resolve'] = () => undefined
    const answer = new Promise<string>((r) => (resolve = r))
    job = { from: gif.from, shown: [], ahead: false, answer, resolve }
    jobs.set(gif.from, job)
    waiting.push(job)
  }
  if (wanted) job.shown.push(wanted)
  else job.ahead = true
  fetchNext()
  gif.preview = await job.answer
  return gif.preview
}

function fetchNext(): void {
  while (loading < AT_ONCE && waiting.length > 0) {
    let at = waiting.findIndex((job) => job.shown.some((shown) => shown()))
    if (at < 0) at = waiting.findIndex((job) => job.ahead)
    if (at < 0) {
      for (const job of waiting.splice(0)) {
        jobs.delete(job.from)
        job.resolve('')
      }
      return
    }
    const [job] = waiting.splice(at, 1)
    if (!job) return
    loading += 1
    const preview = gifPreview(job.from)
    job.resolve(preview)
    const done = (): void => {
      loading -= 1
      jobs.delete(job.from)
      fetchNext()
    }
    preview.then(done, done)
  }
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
