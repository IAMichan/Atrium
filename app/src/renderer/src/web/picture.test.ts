import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { WebSession } from './session'

class Storage {
  private map = new Map<string, string>()
  getItem = (k: string): string | null => this.map.get(k) ?? null
  setItem = (k: string, v: string): void => void this.map.set(k, v)
  removeItem = (k: string): void => void this.map.delete(k)
  clear = (): void => this.map.clear()
}
const page = { build: 'b1', phone: true, controller: {} as object | null, hash: '', search: '' }
const root = { innerHTML: 'logo', querySelector: () => ({}), addEventListener: vi.fn() }
vi.stubGlobal('localStorage', new Storage())
vi.stubGlobal('sessionStorage', new Storage())
vi.stubGlobal('location', page)
vi.stubGlobal('window', { matchMedia: () => ({ matches: page.phone }) })
vi.stubGlobal('navigator', {
  serviceWorker: {
    get controller() {
      return page.controller
    },
  },
})
vi.stubGlobal('document', {
  querySelector: () => ({ content: page.build }),
  getElementById: () => root,
})
const { readPicture, showPicture, writePicture } = await import('./picture')
const { chooseComputer, COPY, COPY_SKIP, dropCopy, forgetEverything, PICTURE, saveSession } =
  await import('./session')

const session: WebSession = {
  token: 't',
  deviceId: 'd',
  userId: 'u',
  name: 'n',
  dataKey: new Uint8Array(32).fill(7),
}
const html = '<div class="app">see you at eight</div>'

beforeEach(() => {
  vi.useRealTimers()
  Object.assign(page, { build: 'b1', phone: true, controller: {}, hash: '', search: '' })
  root.innerHTML = 'logo'
  forgetEverything()
  sessionStorage.clear()
  localStorage.removeItem('atrium.lock')
  saveSession(session, true)
  chooseComputer('h1')
  localStorage.setItem(COPY, 'x')
  writePicture(session, 'h1', html)
})

describe('the picture of the chat list', () => {
  it('is on the page before the app', () => {
    showPicture(session, 'h1')
    expect(root.innerHTML).toBe(html)
  })

  it('cannot be read as it is, or with another key or for another computer', () => {
    expect(localStorage.getItem(PICTURE)).not.toContain('eight')
    expect(atob(localStorage.getItem(PICTURE) ?? '')).not.toContain('eight')
    expect(readPicture({ ...session, dataKey: new Uint8Array(32).fill(8) }, 'h1')).toBeNull()
    expect(readPicture(session, 'h2')).toBeNull()
  })

  it('does not fit another version or another size of screen', () => {
    page.build = 'b2'
    expect(readPicture(session, 'h1')).toBeNull()
    Object.assign(page, { build: 'b1', phone: false })
    expect(readPicture(session, 'h1')).toBeNull()
  })

  it('goes when the copy goes, and when you sign out', () => {
    dropCopy()
    expect(localStorage.getItem(PICTURE)).toBeNull()
    writePicture(session, 'h1', html)
    forgetEverything()
    expect(localStorage.getItem(PICTURE)).toBeNull()
  })

  it('is too old after some weeks', () => {
    vi.useFakeTimers({ now: Date.now() + 366 * 86_400_000 })
    expect(readPicture(session, 'h1')).toBeNull()
  })

  it.each([
    ['behind a passcode', () => localStorage.setItem('atrium.lock', '{}')],
    ['for an address of one chat', () => (page.hash = '#chat')],
    ['in a window with one chat', () => (page.search = '?chat=c1')],
    ['when the page connects first', () => sessionStorage.setItem(COPY_SKIP, '1')],
    ['without the copy', () => localStorage.removeItem(COPY)],
    ['without the worker', () => (page.controller = null)],
  ])('does not show %s', (_, change) => {
    change()
    showPicture(session, 'h1')
    expect(root.innerHTML).toBe('logo')
  })
})
