import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AtriumClient } from '@/api/http'
import type { Mailbox, MailLeaving, MailMessage, MailQuery } from '@/api/mail'
import { setClient } from '@/api/session'

vi.stubGlobal('location', { search: '' })
vi.stubGlobal('window', globalThis)
vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} })
vi.stubGlobal('document', { hasFocus: () => true })
const open = vi.fn()
vi.stubGlobal('open', open)
const { useStore } = await import('@/store')
const { askClear, askLeave } = await import('./leave')

const get = () => useStore.getState()
const mail = (id: string, email: string): MailMessage =>
  ({ id, mailbox_id: 'b1', from: { name: 'Shop', email }, date: Number(id) }) as MailMessage
const plan = (patch: Partial<MailLeaving>): MailLeaving =>
  ({
    way: 'one_click',
    to: 'shop.example',
    url: 'https://shop.example/leave',
    mailbox_id: 'b1',
    from: { name: 'Shop', email: 'news@shop.example' },
    ...patch,
  }) as MailLeaving
const api = {
  leaving: vi.fn(async () => plan({})),
  leave: vi.fn(async () => ({ done: true }) as { done: boolean; problem?: string }),
  list: vi.fn(async (_q: MailQuery) => ({ messages: [] as MailMessage[], more: false })),
}
const initial = get()
const moveMail = vi.fn(async () => undefined)

/** The question on the screen. */
const question = () => {
  const d = get().dialog
  if (d?.type !== 'confirm') throw new Error('Nothing was asked')
  return d
}

beforeEach(() => {
  vi.clearAllMocks()
  setClient({ mail: api } as unknown as AtriumClient)
  useStore.setState(initial, true)
  const box = { id: 'b1', kind: 'imap', email: 'me@example.com' } as Mailbox
  useStore.setState((s) => ({ moveMail, mail: { ...s.mail, boxes: [box] } }))
})

describe('unsubscribing', () => {
  it('does nothing before a yes, and says what goes out', async () => {
    await askLeave('1')
    expect(question().text).toContain('sends one request to shop.example')
    expect(api.leave).not.toHaveBeenCalled()
    await question().run()
    expect(api.leave).toHaveBeenCalledExactlyOnceWith('1')
    expect(get().toast?.text).toMatch(/^Unsubscribed from Shop/)
  })

  it('names the address that a mail comes from', async () => {
    api.leaving.mockResolvedValueOnce(plan({ way: 'mail', to: 'off@shop.example' }))
    await askLeave('1')
    expect(question().text).toContain('a mail from me@example.com to off@shop.example')
  })

  it('leaves a page to the person', async () => {
    api.leaving.mockResolvedValueOnce(plan({ way: 'web' }))
    await askLeave('1')
    await question().run()
    expect(open).toHaveBeenCalledExactlyOnceWith('https://shop.example/leave', '_blank', 'noopener')
    expect(api.leave).not.toHaveBeenCalled()
  })

  it('does not say that it worked when it did not', async () => {
    await askLeave('1')
    api.leave.mockResolvedValueOnce({ done: false, problem: 'The list refused' })
    await expect(question().run()).rejects.toThrow('The list refused')
    expect(get().toast).toBeNull()
  })
})

describe('clearing the mail of one sender', () => {
  it('takes every page, and nobody else', async () => {
    api.list
      .mockResolvedValueOnce({
        messages: [mail('9', 'News@shop.example'), mail('8', 'noor@example.com')],
        more: true,
      })
      .mockResolvedValueOnce({ messages: [mail('7', 'news@shop.example')], more: false })
    await askClear('b1', { name: 'Shop', email: 'news@shop.example' }, 'trash')
    expect(api.list.mock.calls[1]?.[0]).toMatchObject({ role: 'inbox', before: 8, before_id: '8' })
    expect(question()).toMatchObject({ title: 'Move 2 mails of Shop to the trash?', danger: true })
    expect(moveMail).not.toHaveBeenCalled()
    await question().run()
    expect(moveMail).toHaveBeenCalledExactlyOnceWith(['9', '7'], { role: 'trash' })
  })

  it('asks nothing when there is nothing', async () => {
    await askClear('b1', { name: 'Shop', email: 'news@shop.example' }, 'archive')
    expect(get().dialog).toBeNull()
    expect(get().toast?.text).toBe('There is no mail of Shop in the inbox')
  })
})
