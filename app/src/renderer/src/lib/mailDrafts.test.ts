import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  draftText,
  isUntouched,
  loadMailDrafts,
  saveMailDrafts,
  type MailDraft,
} from './mailDrafts'

const stored = new Map<string, string>()
vi.stubGlobal('localStorage', {
  getItem: (k: string) => stored.get(k) ?? null,
  setItem: (k: string, v: string) => stored.set(k, v),
})

const draft = (patch: Partial<MailDraft> = {}): MailDraft => {
  const d: MailDraft = {
    id: 'd1',
    mailboxId: 'b1',
    to: [],
    cc: [],
    bcc: [],
    subject: '',
    text: 'Hi',
    files: [],
    state: 'writing',
    start: '',
    at: 1,
    ...patch,
  }
  return { ...d, start: draftText(d) }
}

beforeEach(() => stored.clear())

describe('mail drafts', () => {
  it('come back as they were', () => {
    saveMailDrafts([draft({ subject: 'Offer', to: [{ email: 'a@x.nl' }] })], true)
    expect(loadMailDrafts()[0]).toMatchObject({ subject: 'Offer', to: [{ email: 'a@x.nl' }] })
  })
  it('never go out by themselves after a restart, and say what happened', () => {
    saveMailDrafts(
      [draft({ state: 'sending' }), draft({ id: 'd2', state: 'held', sendAt: 5 })],
      true,
    )
    const [sending, held] = loadMailDrafts()
    expect(sending).toMatchObject({
      state: 'writing',
      problem: expect.stringContaining('sent mail'),
    })
    expect(held).toMatchObject({ state: 'writing', problem: expect.stringContaining('Not sent') })
    expect(held?.sendAt).toBeUndefined()
  })
  it('ignores damaged storage', () => {
    stored.set('atrium.mail.drafts', '{"a":1}')
    expect(loadMailDrafts()).toEqual([])
    stored.set('atrium.mail.drafts', '[{"id":"x"},null]')
    expect(loadMailDrafts()).toEqual([])
  })
  it('knows whether something was written', () => {
    expect(isUntouched(draft())).toBe(true)
    expect(isUntouched({ ...draft(), text: 'Hi there' })).toBe(false)
  })
})
