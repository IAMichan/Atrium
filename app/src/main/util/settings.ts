import type { DesktopSettings } from '../../shared/ipc'

export const DEFAULT_SETTINGS: DesktopSettings = {
  // On Windows closing the window keeps Atrium running for new messages. macOS does that without a
  // tray, and not every Linux desktop shows one: a hidden window would be hard to get back there.
  tray: process.platform === 'win32',
  openAtLogin: false,
  globalHotkey: '',
  proxy: '',
  proxyLocked: false,
  autoUpdate: true,
  betaUpdates: false,
  hideFromCapture: false,
}

const MODIFIERS = new Set([
  'command',
  'cmd',
  'control',
  'ctrl',
  'commandorcontrol',
  'cmdorctrl',
  'alt',
  'option',
  'altgr',
  'shift',
  'super',
  'meta',
])

const NAMED_KEYS = new Set(
  (
    'plus space tab capslock numlock scrolllock backspace delete insert return enter up down left ' +
    'right home end pageup pagedown escape esc printscreen numdec numadd numsub nummult numdiv'
  ).split(' '),
)

function isKey(part: string): boolean {
  const key = part.toLowerCase()
  return (
    /^[a-z0-9]$/.test(key) ||
    /^f([1-9]|1\d|2[0-4])$/.test(key) ||
    /^num[0-9]$/.test(key) ||
    NAMED_KEYS.has(key) ||
    /^[)!@#$%^&*(:;+=<,_\-.>?/~`{\]}[|\\"']$/.test(part)
  )
}

/** "Ctrl+Shift+A". Needs a modifier (except for function keys) so typing is never hijacked. */
export function isValidAccelerator(value: string): boolean {
  if (value.length > 64) return false
  const parts = value.split('+')
  // "Ctrl++" has an empty last part: the key is "+".
  if (parts.length >= 2 && parts[parts.length - 1] === '' && parts[parts.length - 2] === '') {
    parts.splice(-2, 2, '+')
  }
  const key = parts.pop() ?? ''
  if (!isKey(key)) return false
  if (parts.some((part) => !MODIFIERS.has(part.toLowerCase()))) return false
  if (new Set(parts.map((p) => p.toLowerCase())).size !== parts.length) return false
  return parts.length > 0 || /^f\d+$/i.test(key)
}

export interface ProxyInfo {
  /** The URL as it is used, with credentials. */
  url: string
  /** Safe to show and log: the password is replaced. */
  display: string
  hasPassword: boolean
  host: string
  port: string
  username: string
  password: string
}

const PROXY_PROTOCOLS = new Set(['http:', 'https:', 'socks5:', 'socks5h:'])

export function parseProxy(input: string): ProxyInfo | { error: string } {
  const text = input.trim()
  if (text.length > 2048 || /\s/.test(text)) return { error: 'That proxy address is not valid.' }
  let url: URL
  try {
    url = new URL(text)
  } catch {
    return { error: 'The proxy must look like http://host:port or socks5://host:port.' }
  }
  if (!PROXY_PROTOCOLS.has(url.protocol)) {
    return { error: 'The proxy must start with http://, https:// or socks5://.' }
  }
  if (!url.hostname) return { error: 'The proxy address needs a host name.' }
  if ((url.pathname !== '/' && url.pathname !== '') || url.search || url.hash) {
    return { error: 'The proxy address cannot have a path. Use http://host:port.' }
  }
  const username = decodeURIComponent(url.username)
  const password = decodeURIComponent(url.password)
  const shown = new URL(url.href)
  if (shown.password) shown.password = '***'
  return {
    url: `${url.protocol}//${url.username ? `${url.username}${url.password ? `:${url.password}` : ''}@` : ''}${url.host}`,
    display: `${shown.protocol}//${shown.username ? `${shown.username}${shown.password ? `:${shown.password}` : ''}@` : ''}${shown.host}`,
    hasPassword: !!password,
    host: url.hostname,
    port: url.port,
    username,
    password,
  }
}

/** A proxy URL that is safe to show or log; anything unparsable is hidden completely. */
export function redactProxy(url: string): string {
  if (!url) return ''
  const info = parseProxy(url)
  return 'error' in info ? '' : info.display
}

const PROXY_VARS = [
  'HTTP_PROXY',
  'HTTPS_PROXY',
  'ALL_PROXY',
  'http_proxy',
  'https_proxy',
  'all_proxy',
]

/**
 * Takes the place of a proxy that cannot be opened. Nothing answers there, so nothing goes out:
 * connecting directly would show the networks the address that the proxy hides. It is a SOCKS one,
 * because mailboxes do not use an HTTP proxy and would connect directly.
 */
export const OFFLINE_PROXY = 'socks5://127.0.0.1:1'

/** Environment for the core. The core must still reach its own loopback API without the proxy. */
export function proxyEnv(proxy: string): Record<string, string> {
  if (!proxy) return {}
  const env: Record<string, string> = {
    NO_PROXY: '127.0.0.1,localhost',
    no_proxy: '127.0.0.1,localhost',
  }
  for (const name of PROXY_VARS) env[name] = proxy
  return env
}

/** Chromium rules: never send this computer or the home network through the proxy. */
export const PROXY_BYPASS =
  '<local>;127.0.0.1;localhost;[::1];10.0.0.0/8;172.16.0.0/12;192.168.0.0/16'

export function proxyRules(proxy: ProxyInfo): string {
  const scheme = proxy.url.split(':')[0] ?? 'http'
  return `${scheme === 'socks5h' ? 'socks5' : scheme}://${proxy.host.includes(':') ? `[${proxy.host}]` : proxy.host}${proxy.port ? `:${proxy.port}` : ''}`
}

/**
 * Reads what is on disk. Anything wrong falls back to the default for that field only. Someone
 * who installed a beta (`onBeta`) gets betas until they say otherwise.
 */
export function parseSettings(
  raw: unknown,
  onBeta = false,
): DesktopSettings & { proxyEnc: string } {
  const value = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const hotkey = typeof value.globalHotkey === 'string' ? value.globalHotkey : ''
  const proxy = typeof value.proxy === 'string' ? value.proxy : ''
  return {
    tray: typeof value.tray === 'boolean' ? value.tray : DEFAULT_SETTINGS.tray,
    openAtLogin: value.openAtLogin === true,
    globalHotkey: isValidAccelerator(hotkey) ? hotkey : '',
    proxy: proxy && !('error' in parseProxy(proxy)) ? proxy : '',
    proxyLocked: false,
    autoUpdate: value.autoUpdate !== false,
    betaUpdates: typeof value.betaUpdates === 'boolean' ? value.betaUpdates : onBeta,
    hideFromCapture: value.hideFromCapture === true,
    proxyEnc: typeof value.proxyEnc === 'string' ? value.proxyEnc : '',
  }
}

/** Checks a patch from the renderer. Unknown keys and wrong types are refused. */
export function parsePatch(raw: unknown): Partial<DesktopSettings> | { error: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { error: 'Invalid settings.' }
  const patch: Partial<DesktopSettings> = {}
  for (const [key, value] of Object.entries(raw)) {
    if (
      key === 'tray' ||
      key === 'openAtLogin' ||
      key === 'autoUpdate' ||
      key === 'betaUpdates' ||
      key === 'hideFromCapture'
    ) {
      if (typeof value !== 'boolean') return { error: 'Invalid settings.' }
      patch[key] = value
    } else if (key === 'globalHotkey') {
      if (typeof value !== 'string') return { error: 'Invalid settings.' }
      const text = value.trim()
      if (text && !isValidAccelerator(text)) {
        return { error: 'That shortcut is not valid. Try something like Ctrl+Shift+A.' }
      }
      patch.globalHotkey = text
    } else if (key === 'proxy') {
      if (typeof value !== 'string') return { error: 'Invalid settings.' }
      patch.proxy = value.trim()
    } else {
      return { error: 'Invalid settings.' }
    }
  }
  return patch
}
