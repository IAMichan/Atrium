import type { Gif } from '../shared/ipc'
import { HttpError, httpRequest } from './http'
import type { Secrets } from './secrets'
import { isGiphyId, isGiphyMediaUrl } from './util/urls'

const API = 'https://api.giphy.com/v1/gifs'
const LIMIT = 24
const API_TIMEOUT_MS = 15_000
const API_MAX_BYTES = 2 * 1024 * 1024
const PREVIEW_MAX_BYTES = 700 * 1024
const GIF_MAX_BYTES = 15 * 1024 * 1024
const PARALLEL = 6

interface Rendition {
  url?: unknown
  width?: unknown
  height?: unknown
  size?: unknown
  mp4?: unknown
  mp4_size?: unknown
}
interface Item {
  id?: unknown
  title?: unknown
  images?: Record<string, Rendition | undefined>
}

async function needKey(secrets: Secrets): Promise<string> {
  const key = await secrets.get('giphy')
  if (!key) throw new Error('Add your GIPHY key in Settings to search GIFs.')
  return key
}

async function api(path: string, params: Record<string, string>, key: string): Promise<unknown> {
  const query = new URLSearchParams({ ...params, api_key: key })
  try {
    const result = await httpRequest({
      url: `${API}${path}?${query}`,
      headers: { Accept: 'application/json' },
      timeoutMs: API_TIMEOUT_MS,
      maxBytes: API_MAX_BYTES,
    })
    if (result.status === 401 || result.status === 403) {
      throw new Error('GIPHY did not accept your key. Check it in Settings.')
    }
    if (result.status === 429) throw new Error('GIPHY says you searched too much. Try again later.')
    if (result.status === 404) throw new Error('That GIF is no longer available.')
    if (result.status !== 200)
      throw new Error('GIPHY has a problem right now. Try again in a moment.')
    return JSON.parse(result.body.toString('utf8')) as unknown
  } catch (error) {
    if (error instanceof HttpError) {
      throw new Error('Could not reach GIPHY. Check your connection and try again.', {
        cause: error,
      })
    }
    if (error instanceof SyntaxError)
      throw new Error('GIPHY sent an answer Atrium cannot read.', { cause: error })
    throw error
  }
}

const dimension = (value: unknown): number => {
  const n = Number(value)
  return Number.isFinite(n) && n > 0 && n < 5000 ? Math.round(n) : 0
}

async function preview(item: Item): Promise<Gif | null> {
  if (!isGiphyId(item.id)) return null
  const image = item.images?.fixed_width_downsampled ?? item.images?.fixed_width_small
  if (!image || !isGiphyMediaUrl(image.url)) return null
  const width = dimension(image.width)
  const height = dimension(image.height)
  if (!width || !height) return null
  try {
    const result = await httpRequest({
      url: image.url as string,
      timeoutMs: API_TIMEOUT_MS,
      maxBytes: PREVIEW_MAX_BYTES,
    })
    if (result.status !== 200 || !result.headers['content-type']?.startsWith('image/')) return null
    const type = result.headers['content-type'].split(';')[0] ?? 'image/gif'
    return {
      id: item.id,
      title: typeof item.title === 'string' ? item.title.slice(0, 200) : '',
      preview: `data:${type};base64,${result.body.toString('base64')}`,
      width,
      height,
    }
  } catch {
    // One broken preview must not hide the others.
    return null
  }
}

export async function searchGifs(secrets: Secrets, query: unknown): Promise<Gif[]> {
  if (typeof query !== 'string' || query.length > 200) throw new Error('That search is too long.')
  const key = await needKey(secrets)
  const text = query.trim()
  const json = (await api(
    text ? '/search' : '/trending',
    {
      ...(text ? { q: text } : {}),
      limit: String(LIMIT),
      rating: 'pg-13',
      bundle: 'messaging_non_clips',
    },
    key,
  )) as { data?: unknown }
  const items = Array.isArray(json.data) ? (json.data as Item[]) : []
  const gifs: Gif[] = []
  for (let i = 0; i < items.length; i += PARALLEL) {
    const batch = await Promise.all(items.slice(i, i + PARALLEL).map((item) => preview(item ?? {})))
    for (const gif of batch) if (gif) gifs.push(gif)
  }
  return gifs
}

/** The version to send: as an MP4 for networks that show a GIF as a video that loops. */
export function pickGif(
  images: Record<string, Rendition | undefined> | undefined,
  video: boolean,
): string | null {
  const versions = [
    images?.original,
    images?.downsized_large,
    images?.downsized,
    images?.fixed_height,
  ]
    .map((r) => (video ? { url: r?.mp4, size: r?.mp4_size } : { url: r?.url, size: r?.size }))
    .filter((r) => isGiphyMediaUrl(r.url))
  // The original can be huge: fall back to a smaller version when it is.
  const chosen = versions.find((r) => !(Number(r.size) > GIF_MAX_BYTES)) ?? versions[0]
  return (chosen?.url as string | undefined) ?? null
}

export async function downloadGif(
  secrets: Secrets,
  id: unknown,
  video: unknown,
): Promise<ArrayBuffer> {
  if (!isGiphyId(id)) throw new Error('That GIF is not valid.')
  const key = await needKey(secrets)
  const json = (await api(`/${id}`, {}, key)) as { data?: Item }
  const images = json.data?.images
  const url = (video === true && pickGif(images, true)) || pickGif(images, false)
  if (!url) throw new Error('That GIF is no longer available.')
  try {
    const result = await httpRequest({
      url,
      timeoutMs: 45_000,
      maxBytes: GIF_MAX_BYTES,
    })
    if (result.status !== 200 || !/^(image|video)\//.test(result.headers['content-type'] ?? '')) {
      throw new Error('That GIF is no longer available.')
    }
    const { buffer, byteOffset, byteLength } = result.body
    return buffer.slice(byteOffset, byteOffset + byteLength) as ArrayBuffer
  } catch (error) {
    if (error instanceof HttpError) {
      throw new Error(
        error.kind === 'too-large'
          ? 'That GIF is too large to send.'
          : 'Could not download the GIF. Try again.',
        { cause: error },
      )
    }
    throw error
  }
}
