import { describe, expect, it, vi } from 'vitest'
import {
  DEFAULT_SETTINGS,
  isValidAccelerator,
  parsePatch,
  parseProxy,
  parseSettings,
  proxyEnv,
  proxyRules,
  redactProxy,
} from './settings'

describe('isValidAccelerator', () => {
  it('accepts modifier combinations and function keys', () => {
    for (const ok of [
      'Ctrl+Shift+A',
      'CommandOrControl+Alt+Space',
      'Alt+F4',
      'F12',
      'Ctrl+1',
      'Super+Up',
      'Ctrl++',
    ]) {
      expect(isValidAccelerator(ok), ok).toBe(true)
    }
  })
  it('refuses a bare letter, unknown names and duplicates', () => {
    for (const bad of [
      'A',
      'Ctrl',
      'Ctrl+',
      'Ctrl+Banana',
      'Banana+A',
      'Ctrl+Ctrl+A',
      '',
      'Ctrl+A+B',
      'x'.repeat(100),
    ]) {
      expect(isValidAccelerator(bad), bad).toBe(false)
    }
  })
})

describe('parseProxy', () => {
  it('accepts http, https and socks5', () => {
    expect(parseProxy('http://proxy.example.com:8080')).toMatchObject({
      host: 'proxy.example.com',
      port: '8080',
      hasPassword: false,
    })
    expect(parseProxy('socks5://127.0.0.1:1080')).toMatchObject({ host: '127.0.0.1' })
    expect(parseProxy('https://p.example.com')).toMatchObject({ port: '' })
  })
  it('refuses other schemes, paths and junk', () => {
    for (const bad of [
      '',
      'proxy:8080',
      'ftp://x:1',
      'http://',
      'http://x:99999',
      'http://x:8080/path',
      'http://x:8080?a=1',
      'http://x y',
      'javascript:alert(1)',
    ]) {
      expect(parseProxy(bad), bad).toHaveProperty('error')
    }
  })
  it('hides the password everywhere it can be shown', () => {
    const info = parseProxy('http://me:s3cret!@proxy.example.com:8080')
    expect('error' in info).toBe(false)
    if ('error' in info) return
    expect(info.hasPassword).toBe(true)
    expect(info.password).toBe('s3cret!')
    expect(info.display).not.toContain('s3cret')
    expect(info.display).toBe('http://me:***@proxy.example.com:8080')
    expect(redactProxy('http://me:s3cret@proxy.example.com:8080')).not.toContain('s3cret')
    expect(redactProxy('garbage with s3cret')).toBe('')
  })
  it('builds Chromium rules without credentials', () => {
    const info = parseProxy('http://me:pw@proxy.example.com:8080')
    if ('error' in info) throw new Error('unexpected')
    expect(proxyRules(info)).toBe('http://proxy.example.com:8080')
    const socks = parseProxy('socks5h://p.example.com:1080')
    if ('error' in socks) throw new Error('unexpected')
    expect(proxyRules(socks)).toBe('socks5://p.example.com:1080')
  })
})

describe('proxyEnv', () => {
  it('is empty without a proxy', () => {
    expect(proxyEnv('')).toEqual({})
  })
  it('sets every variable and always spares loopback', () => {
    const env = proxyEnv('http://proxy.example.com:8080')
    for (const name of ['HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY', 'http_proxy', 'https_proxy']) {
      expect(env[name]).toBe('http://proxy.example.com:8080')
    }
    expect(env.NO_PROXY).toBe('127.0.0.1,localhost')
  })
})

describe('parseSettings', () => {
  it('survives garbage', () => {
    for (const raw of [undefined, null, 5, 'x', [], {}]) {
      expect(parseSettings(raw)).toMatchObject(DEFAULT_SETTINGS)
    }
  })
  it('gives betas to someone on a beta until they say otherwise', () => {
    expect(parseSettings({}, true).betaUpdates).toBe(true)
    expect(parseSettings({ betaUpdates: false }, true).betaUpdates).toBe(false)
    expect(parseSettings({ betaUpdates: true }, false).betaUpdates).toBe(true)
  })
  it('keeps running in the tray by default on Windows only, and keeps a stored choice', async () => {
    const platform = vi.spyOn(process, 'platform', 'get')
    try {
      for (const [name, tray] of [
        ['win32', true],
        ['darwin', false],
        ['linux', false],
      ] as const) {
        platform.mockReturnValue(name)
        vi.resetModules()
        const settings = await import('./settings')
        expect(settings.parseSettings({ betaUpdates: true }).tray, name).toBe(tray)
        expect(settings.parseSettings({ tray: false }).tray, name).toBe(false)
        expect(settings.parseSettings({ tray: true }).tray, name).toBe(true)
      }
    } finally {
      platform.mockRestore()
      vi.resetModules()
    }
  })
  it('shows Atrium in screenshots unless you said otherwise', () => {
    expect(parseSettings({}).hideFromCapture).toBe(false)
    expect(parseSettings({ hideFromCapture: 'yes' }).hideFromCapture).toBe(false)
    expect(parseSettings({ hideFromCapture: true }).hideFromCapture).toBe(true)
    expect(parsePatch({ hideFromCapture: true })).toEqual({ hideFromCapture: true })
    expect(parsePatch({ hideFromCapture: 1 })).toHaveProperty('error')
  })
  it('falls back per field', () => {
    expect(
      parseSettings({ tray: 'yes', openAtLogin: true, globalHotkey: 'banana', proxy: 'nope' }),
    ).toMatchObject({
      tray: DEFAULT_SETTINGS.tray,
      openAtLogin: true,
      globalHotkey: '',
      proxy: '',
    })
    expect(
      parseSettings({ tray: true, globalHotkey: 'Ctrl+Shift+A', proxy: 'http://p:1' }),
    ).toMatchObject({
      tray: true,
      globalHotkey: 'Ctrl+Shift+A',
      proxy: 'http://p:1',
    })
  })
})

describe('parsePatch', () => {
  it('accepts known fields of the right type', () => {
    expect(parsePatch({ tray: true, globalHotkey: ' Ctrl+Alt+K ', proxy: ' ' })).toEqual({
      tray: true,
      globalHotkey: 'Ctrl+Alt+K',
      proxy: '',
    })
  })
  it('refuses unknown keys, wrong types and bad shortcuts', () => {
    for (const bad of [
      null,
      5,
      [],
      { tray: 'on' },
      { openAtLogin: 1 },
      { proxy: 3 },
      { extra: true },
      { globalHotkey: 'A' },
    ]) {
      expect(parsePatch(bad), JSON.stringify(bad)).toHaveProperty('error')
    }
  })
})
