import { existsSync } from 'node:fs'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { app, globalShortcut } from 'electron'
import type { DesktopSettings } from '../shared/ipc'
import { decryptText, ENCRYPTION_UNAVAILABLE, canEncrypt, encryptText } from './secrets'
import { readJson, writeJson } from './jsonFile'
import { setActiveProxy } from './proxy'
import { desktopEntry } from './util/autostart'
import { isBeta } from './util/semver'
import {
  DEFAULT_SETTINGS,
  parsePatch,
  parseProxy,
  parseSettings,
  proxyEnv,
  redactProxy,
} from './util/settings'

export interface DesktopHooks {
  /** Shows or hides the notification-area icon. */
  setTray(on: boolean): void
  toggleWindow(): void
  /** The core needs the proxy as environment variables, and a restart to see them. */
  setCoreEnv(env: Record<string, string>): void
  restartCore(): void
  setAutoUpdate(on: boolean): void
  setBetaUpdates(on: boolean): void
  setHideFromCapture(on: boolean): void
}

const isLinux = process.platform === 'linux'

/** The portable Windows build unpacks to a new temp folder on every start: use the real file. */
const launcher = (): string =>
  process.env.PORTABLE_EXECUTABLE_FILE || process.env.APPIMAGE || process.execPath

function loginArgs(): string[] {
  return app.isPackaged ? ['--hidden'] : [app.getAppPath(), '--hidden']
}

function autostartFile(): string {
  const config = process.env.XDG_CONFIG_HOME || join(homedir(), '.config')
  return join(config, 'autostart', 'atrium.desktop')
}

async function setLinuxAutostart(on: boolean): Promise<void> {
  const file = autostartFile()
  try {
    if (!on) {
      await rm(file, { force: true })
      return
    }
    await mkdir(join(file, '..'), { recursive: true })
    await writeFile(file, desktopEntry(launcher(), loginArgs()))
  } catch {
    throw new Error(
      'Could not change the start-at-login setting. Check the permissions of your autostart folder.',
    )
  }
}

function setLoginItem(on: boolean): Promise<void> | void {
  if (isLinux) return setLinuxAutostart(on)
  app.setLoginItemSettings({ openAtLogin: on, path: launcher(), args: loginArgs() })
  if (app.getLoginItemSettings({ path: launcher(), args: loginArgs() }).openAtLogin !== on) {
    throw new Error('Your system did not allow changing the start-at-login setting.')
  }
}

/** Settings that belong to the computer: tray, start at login, global shortcut and proxy. */
export class DesktopSettingsStore {
  private settings: DesktopSettings = { ...DEFAULT_SETTINGS }
  private activeHotkey = ''
  /** A proxy with a password that the keyring could not open this time. It stays for a next start. */
  private lockedProxy = ''
  private readonly file = join(app.getPath('userData'), 'desktop-settings.json')

  constructor(private readonly hooks: DesktopHooks) {}

  get tray(): boolean {
    return this.settings.tray
  }

  /** What the renderer sees: never a proxy password. */
  view(): DesktopSettings {
    return {
      ...this.settings,
      globalHotkey: this.activeHotkey,
      proxy: redactProxy(this.settings.proxy),
    }
  }

  /** The proxy URL with credentials, for the core and the network stack only. */
  get proxyUrl(): string {
    return this.settings.proxy
  }

  /** Reads the file, and sets the proxy that the core and the network stack start with. */
  async load(): Promise<void> {
    const raw = await readJson(this.file)
    const { proxyEnc, ...stored } = parseSettings(raw, isBeta(app.getVersion()))
    // Remembered now: after an update to a stable version the version no longer tells.
    // A file that is there but cannot be read right now is left alone.
    if (
      stored.betaUpdates &&
      (raw || !existsSync(this.file)) &&
      (raw as { betaUpdates?: unknown } | undefined)?.betaUpdates !== true
    ) {
      await writeJson(this.file, { ...(raw as object | undefined), betaUpdates: true }).catch(
        () => undefined,
      )
    }
    let proxy = stored.proxy
    if (proxyEnc) {
      const opened = await decryptText(proxyEnc)
      proxy = opened ?? ''
      if (opened === null) this.lockedProxy = proxyEnc
    }
    if (proxy && 'error' in parseProxy(proxy)) proxy = ''
    this.settings = { ...stored, proxy }

    // Before there is a window, so that it is never shown for a moment.
    this.hooks.setHideFromCapture(this.settings.hideFromCapture)
    this.hooks.setCoreEnv(proxyEnv(proxy))
    await setActiveProxy(proxy).catch(() => undefined)
  }

  /** Applies the rest after `load`. A setting that cannot be applied is skipped, not fatal. */
  async apply(): Promise<void> {
    // Off is how it starts, and turning it off would show a window that is still loading.
    if (this.settings.tray) this.hooks.setTray(true)
    this.hooks.setBetaUpdates(this.settings.betaUpdates)
    this.hooks.setAutoUpdate(this.settings.autoUpdate)
    try {
      this.applyHotkey(this.settings.globalHotkey)
    } catch {
      // Another app has it right now. view() shows it as off; the file keeps it for next time.
    }
    // The system may have changed it behind our back: bring it back in line.
    try {
      await setLoginItem(this.settings.openAtLogin)
    } catch {
      // Not worth stopping the app for.
    }
  }

  private applyHotkey(next: string): void {
    if (next === this.activeHotkey) return
    if (next) {
      let ok: boolean
      try {
        ok = globalShortcut.register(next, () => this.hooks.toggleWindow())
      } catch (error) {
        throw new Error('That shortcut is not valid. Try something like Ctrl+Shift+A.', {
          cause: error,
        })
      }
      if (!ok) {
        throw new Error(
          'That shortcut is already used by another app, or your system does not allow it. Pick a different one.',
        )
      }
    }
    if (this.activeHotkey) globalShortcut.unregister(this.activeHotkey)
    this.activeHotkey = next
  }

  private async persist(settings: DesktopSettings): Promise<void> {
    const info = settings.proxy ? parseProxy(settings.proxy) : null
    const secret = info && !('error' in info) && info.hasPassword
    await writeJson(this.file, {
      version: 1,
      tray: settings.tray,
      openAtLogin: settings.openAtLogin,
      globalHotkey: settings.globalHotkey,
      proxy: secret ? '' : settings.proxy,
      autoUpdate: settings.autoUpdate,
      betaUpdates: settings.betaUpdates,
      hideFromCapture: settings.hideFromCapture,
      // Another setting changes: that is no reason to lose the proxy that is locked now.
      proxyEnc: secret ? await encryptText(settings.proxy) : settings.proxy ? '' : this.lockedProxy,
    })
    if (settings.proxy) this.lockedProxy = ''
  }

  /** Applies the change, or changes nothing and throws a sentence a person can act on. */
  async update(raw: unknown): Promise<DesktopSettings> {
    const patch = parsePatch(raw)
    if ('error' in patch) throw new Error(patch.error)
    const current = this.settings
    const next: DesktopSettings = { ...current }
    // The settings page sees a hidden password. Sending that back means "unchanged".
    const proxyUnchanged = patch.proxy !== undefined && patch.proxy === redactProxy(current.proxy)
    if (patch.tray !== undefined) next.tray = patch.tray
    if (patch.openAtLogin !== undefined) next.openAtLogin = patch.openAtLogin
    if (patch.autoUpdate !== undefined) next.autoUpdate = patch.autoUpdate
    if (patch.betaUpdates !== undefined) next.betaUpdates = patch.betaUpdates
    if (patch.hideFromCapture !== undefined) next.hideFromCapture = patch.hideFromCapture
    if (patch.globalHotkey !== undefined) next.globalHotkey = patch.globalHotkey
    if (patch.proxy !== undefined && !proxyUnchanged) {
      if (patch.proxy) {
        const info = parseProxy(patch.proxy)
        if ('error' in info) throw new Error(info.error)
        if (info.hasPassword && !(await canEncrypt())) {
          throw new Error(`Atrium cannot store a proxy password. ${ENCRYPTION_UNAVAILABLE}`)
        }
        next.proxy = info.url
      } else next.proxy = ''
    }

    const undo: Array<() => Promise<void> | void> = []
    try {
      if (patch.globalHotkey !== undefined && next.globalHotkey !== this.activeHotkey) {
        const before = this.activeHotkey
        this.applyHotkey(next.globalHotkey)
        undo.push(() => this.applyHotkey(before))
      }
      if (next.openAtLogin !== current.openAtLogin) {
        await setLoginItem(next.openAtLogin)
        undo.push(() => setLoginItem(current.openAtLogin))
      }
      if (next.proxy !== current.proxy) {
        await setActiveProxy(next.proxy)
        undo.push(() => setActiveProxy(current.proxy))
      }
      await this.persist(next)
    } catch (error) {
      for (const step of undo.reverse()) await Promise.resolve(step()).catch(() => undefined)
      throw error
    }

    this.settings = next
    if (next.tray !== current.tray) this.hooks.setTray(next.tray)
    if (next.hideFromCapture !== current.hideFromCapture)
      this.hooks.setHideFromCapture(next.hideFromCapture)
    if (next.betaUpdates !== current.betaUpdates) this.hooks.setBetaUpdates(next.betaUpdates)
    if (next.autoUpdate !== current.autoUpdate) this.hooks.setAutoUpdate(next.autoUpdate)
    if (next.proxy !== current.proxy) {
      this.hooks.setCoreEnv(proxyEnv(next.proxy))
      this.hooks.restartCore()
    }
    return this.view()
  }
}
