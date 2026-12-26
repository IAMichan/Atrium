import { describe, expect, it } from 'vitest'
import type { DesktopSettings } from '../../shared/ipc'
import { confirmationFor } from './confirmChange'

const base: DesktopSettings = {
  tray: false,
  openAtLogin: false,
  globalHotkey: '',
  proxy: '',
  proxyLocked: false,
  autoUpdate: true,
  betaUpdates: false,
  hideFromCapture: false,
}

describe('confirmationFor', () => {
  it('asks for a new proxy and shows its host, not its password', () => {
    const c = confirmationFor(base, { proxy: 'http://user:secret@proxy.example.net:3128' })
    expect(c?.lines).toEqual([
      { text: 'Send all Atrium traffic through the proxy {0}.', value: 'proxy.example.net:3128' },
    ])
    expect(JSON.stringify(c)).not.toContain('secret')
  })
  it('asks before the proxy goes, not when it is unchanged', () => {
    const current = { ...base, proxy: 'http://user:***@proxy.example.net:3128' }
    expect(confirmationFor(current, { proxy: current.proxy })).toBeNull()
    expect(confirmationFor(current, { proxy: '' })?.lines).toEqual([
      {
        text: 'Send all Atrium traffic directly, without the proxy {0}.',
        value: 'proxy.example.net:3128',
      },
    ])
    expect(confirmationFor(base, { proxy: '' })).toBeNull()
  })
  it('asks before Atrium goes on without a proxy that is locked', () => {
    const current = { ...base, proxyLocked: true }
    expect(confirmationFor(current, { proxy: '' })?.lines).toEqual([
      { text: 'Send all Atrium traffic directly, without your proxy.', value: '' },
    ])
    expect(confirmationFor(current, { tray: true })).toBeNull()
  })
  it('does not ask for harmless settings', () => {
    const patch = { globalHotkey: 'Ctrl+Shift+A', openAtLogin: true, tray: true }
    expect(confirmationFor(base, patch)).toBeNull()
  })
})
