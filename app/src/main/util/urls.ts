/** URL checks for everything the main process fetches. Pure, no electron imports. */

function parse(value: string): URL | null {
  try {
    return new URL(value)
  } catch {
    return null
  }
}

/** localhost, loopback, link-local and private network addresses (IPv4 and IPv6). */
export function isLocalHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '')
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) return true
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host)
  if (v4) {
    const [a = 0, b = 0] = v4.slice(1).map(Number)
    return (
      a === 127 ||
      a === 10 ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 169 && b === 254)
    )
  }
  if (host.includes(':')) {
    if (host === '::1') return true
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(host)
    if (mapped?.[1]) return isLocalHost(mapped[1])
    return /^f[cd][0-9a-f]{2}:/.test(host) || /^fe[89ab][0-9a-f]:/.test(host)
  }
  return false
}

export interface AiBase {
  /** Without a trailing slash. */
  base: string
  /** Local models need no key. */
  local: boolean
}

/** https for any service; plain http only for this computer or the home network. */
export function parseAiBase(value: unknown): AiBase | { error: string } {
  if (typeof value !== 'string' || !value.trim()) {
    return { error: 'Add the address of your AI service in Settings.' }
  }
  const url = parse(value.trim())
  if (!url || (url.protocol !== 'https:' && url.protocol !== 'http:')) {
    return { error: 'The AI address must start with https:// (or http:// for a local model).' }
  }
  if (url.username || url.password) {
    return { error: 'Leave the key out of the AI address and add it as the key instead.' }
  }
  if (url.search || url.hash) return { error: 'The AI address cannot contain ? or #.' }
  const local = isLocalHost(url.hostname)
  if (url.protocol === 'http:' && !local) {
    return { error: 'Use https:// for this AI address. Plain http is only for local models.' }
  }
  return { base: `${url.origin}${url.pathname.replace(/\/+$/, '')}`, local }
}

const CORE_MEDIA_PATH = /^\/v1\/media\/[0-9a-f]{64}$/

/** One file of one message: its id, and its place in the message such as "2" or "1.3". */
const CORE_MAIL_FILE_PATH =
  /^\/v1\/mail\/messages\/[A-Za-z0-9-]{1,100}\/files\/\d{1,4}(?:\.\d{1,4}){0,20}$/

function isOnCore(value: unknown, coreBaseUrl: string, path: RegExp): boolean {
  if (typeof value !== 'string') return false
  const url = parse(value)
  const core = parse(coreBaseUrl)
  if (!url || !core || url.origin !== core.origin) return false
  if (url.username || url.password) return false
  return path.test(url.pathname)
}

/** A media object of our own core: same origin and a content hash path, nothing else. */
export const isCoreMediaUrl = (value: unknown, coreBaseUrl: string): boolean =>
  isOnCore(value, coreBaseUrl, CORE_MEDIA_PATH)

/** A file in a mail, from our own core and with the same rules. */
export const isCoreMailFileUrl = (value: unknown, coreBaseUrl: string): boolean =>
  isOnCore(value, coreBaseUrl, CORE_MAIL_FILE_PATH)

/** The same media URL without the token query; the main process sends a header instead. */
export function bareCoreMediaUrl(value: string): string {
  const url = new URL(value)
  return `${url.origin}${url.pathname}`
}

const GIPHY_MEDIA_HOST = /^(media\d{0,2}|i)\.giphy\.com$/

export function isGiphyMediaUrl(value: unknown): boolean {
  if (typeof value !== 'string') return false
  const url = parse(value)
  return (
    !!url &&
    url.protocol === 'https:' &&
    !url.port &&
    !url.username &&
    !url.password &&
    GIPHY_MEDIA_HOST.test(url.hostname)
  )
}

export function isGiphyId(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9]{3,40}$/.test(value)
}

/** The page URL of a window must be the app itself (or the dev server) to use the bridge. */
export function isTrustedPage(url: string, origins: string[]): boolean {
  return origins.some((origin) => url === origin || url.startsWith(`${origin}/`))
}

/** "owner/name" from a GitHub repository URL. */
export function githubRepo(repoUrl: string): { owner: string; name: string } | null {
  const url = parse(repoUrl)
  if (!url || url.hostname !== 'github.com') return null
  const [owner, name] = url.pathname.split('/').filter(Boolean)
  return owner && name ? { owner, name: name.replace(/\.git$/, '') } : null
}

/** localhost and the loopback addresses only: traffic that never leaves this computer. */
export function isLoopbackHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '')
  if (host === 'localhost' || host.endsWith('.localhost') || host === '::1') return true
  if (/^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host)) return true
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(host)
  return !!mapped?.[1] && isLoopbackHost(mapped[1])
}
