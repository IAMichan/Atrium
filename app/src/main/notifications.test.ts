import { beforeEach, describe, expect, it, vi } from 'vitest'

const made = vi.hoisted(
  () => [] as { options: Record<string, unknown>; close: () => void; click?: () => void }[],
)
vi.mock('electron', () => ({
  nativeImage: { createFromDataURL: (url: string) => url },
  Notification: class {
    close = vi.fn()
    show = vi.fn()
    click?: () => void
    constructor(readonly options: Record<string, unknown>) {
      made.push(this)
    }
    on(_event: string, listener: () => void): void {
      this.click = listener
    }
  },
}))
const { Notifications, parseNotification } = await import('./notifications')

const note = (chatId: string, body = 'Hi') => ({ title: 'Sanne', body, chatId, tag: chatId })

beforeEach(() => void made.splice(0))

describe('Notifications', () => {
  it('gives a chat one place, whatever the length of its id', () => {
    const all = new Notifications()
    const long = 'c'.repeat(300)
    for (const id of [long, long, 'other', '', '']) all.show(note(id), () => undefined)
    const ids = made.map((n) => n.options.id as string)
    expect(ids[0]).toBe(ids[1])
    expect(new Set(ids).size).toBe(4)
    expect(ids.every((id) => id.length <= 64)).toBe(true)
  })

  it('takes away the newest one of a chat that was read', () => {
    const all = new Notifications()
    all.show(note('c'), () => undefined)
    all.show(note('c', 'More'), () => undefined)
    all.clear('c')
    all.clear('unknown')
    expect(made[1]?.close).toHaveBeenCalledTimes(1)
  })

  it('opens what was clicked', () => {
    const open = vi.fn()
    new Notifications().show(note('c'), open)
    made[0]?.click?.()
    expect(open).toHaveBeenCalledTimes(1)
  })
})

describe('parseNotification', () => {
  it('only takes a picture that is one', () => {
    const icon = 'data:image/png;base64,AAAA'
    expect(parseNotification({ ...note('c'), icon })?.icon).toBe(icon)
    expect(parseNotification({ ...note('c'), icon: 'file:///C:/x.png' })?.icon).toBeUndefined()
  })
  it('refuses what is no notification', () => {
    expect(parseNotification(null)).toBeNull()
    expect(parseNotification({ title: 1, body: '', chatId: '' })).toBeNull()
  })
})
