import type { DesktopSettings } from '../../shared/ipc'
import { parseProxy } from './settings'

export interface Confirmation {
  /** One line per change, shown in the native dialog; {0} in the text is the value. */
  lines: { text: string; value: string }[]
}

/**
 * A setting that changes where traffic goes needs the user's own click in a native dialog, so a
 * compromised page cannot redirect it. Harmless settings such as a shortcut never ask.
 * `current` is the redacted view, `patch` is already validated. Returns null when nothing needs it.
 */
export function confirmationFor(
  current: DesktopSettings,
  patch: Partial<DesktopSettings>,
): Confirmation | null {
  const lines: Confirmation['lines'] = []
  if (patch.proxy === '' && current.proxyLocked) {
    lines.push({ text: 'Send all Atrium traffic directly, without your proxy.', value: '' })
  } else if (patch.proxy !== undefined && patch.proxy !== current.proxy) {
    const info = parseProxy(patch.proxy || current.proxy)
    const where =
      'error' in info ? 'an unreadable address' : `${info.host}${info.port ? `:${info.port}` : ''}`
    lines.push({
      // Without the proxy the networks see the address of this computer.
      text: patch.proxy
        ? 'Send all Atrium traffic through the proxy {0}.'
        : 'Send all Atrium traffic directly, without the proxy {0}.',
      value: where,
    })
  }
  return lines.length ? { lines } : null
}
