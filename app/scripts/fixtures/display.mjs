// A screen for a test on a computer without one: the one there is, else Xvfb, else a GNOME Shell
// that shows nothing. That last one gets a home folder of its own, away from real accounts.
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'
import { setTimeout as sleep } from 'node:timers/promises'

const which = (name) =>
  (process.env.PATH ?? '')
    .split(':')
    .map((dir) => join(dir, name))
    .find((file) => existsSync(file))

const until = async (ok, what) => {
  for (let i = 0; i < 75; i += 1) {
    if (ok()) return
    await sleep(200)
  }
  throw new Error(`${what} did not start`)
}

/** `at`: another number for each screen of one test. A window behind another one is not drawn. */
export async function openDisplay(at = 0) {
  const { DISPLAY, WAYLAND_DISPLAY } = process.env
  if (process.platform !== 'linux' || DISPLAY || WAYLAND_DISPLAY) {
    return { env: {}, args: [], name: 'the screen of this computer', stop: () => undefined }
  }
  if (which('Xvfb')) {
    const number = 90 + (process.pid % 100) + at * 100
    const child = spawn('Xvfb', [`:${number}`, '-screen', '0', '1440x900x24', '-nolisten', 'tcp'], {
      stdio: 'ignore',
    })
    await until(() => existsSync(`/tmp/.X11-unix/X${number}`), 'Xvfb')
    return { env: { DISPLAY: `:${number}` }, args: [], name: 'Xvfb', stop: () => child.kill() }
  }
  if (!which('gnome-shell') || !which('dbus-run-session')) {
    throw new Error('No screen: install xvfb, or run this from a desktop')
  }
  const home = mkdtempSync(join(tmpdir(), 'atrium-screen-'))
  const run = join(home, 'run')
  mkdirSync(run, { mode: 0o700 })
  const env = { PATH: process.env.PATH, LANG: 'en_US.UTF-8', HOME: home, XDG_RUNTIME_DIR: run }
  const child = spawn(
    'dbus-run-session',
    [
      ...['--', 'gnome-shell', '--headless', '--wayland', '--no-x11'],
      ...['--virtual-monitor', '1440x900', '--wayland-display', 'atrium-test'],
    ],
    { env, stdio: 'ignore', detached: true },
  )
  await until(() => existsSync(join(run, 'atrium-test')), 'GNOME Shell')
  await sleep(1000)
  return {
    env: { WAYLAND_DISPLAY: 'atrium-test', XDG_RUNTIME_DIR: run, HOME: home },
    args: ['--ozone-platform=wayland'],
    name: 'GNOME Shell without a screen',
    stop: async () => {
      try {
        process.kill(-child.pid)
      } catch {
        // It is gone already.
      }
      await sleep(500)
      rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
    },
  }
}
