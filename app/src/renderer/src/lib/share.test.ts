import { describe, expect, it } from 'vitest'
import type { MailBody } from '@/api/mail'
import { addToDraft, mailForChat, messageForMail } from './share'

const mail: MailBody = {
  id: 'e1',
  mailbox_id: 'b1',
  folder_id: 'f1',
  subject: 'Offer',
  from: { name: 'Noor', email: 'noor@example.com' },
  date: 1000,
  snippet: '',
  unread: false,
  starred: false,
  has_files: false,
  remote_images: false,
  text: 'Hi,\r\n\r\nHere it is.\n',
}
const sender = (is_me: boolean) => ({ id: 'p1', name: 'Sanne', is_me }) as never

describe('a mail for a chat', () => {
  it('says who, when and about what', () => {
    expect(mailForChat(mail, '22 December 2026 at 14:05')).toBe(
      'Noor, 22 December 2026 at 14:05\nOffer\n\nHi,\n\nHere it is.',
    )
  })
  it('takes only the selection, and works without a subject or text', () => {
    expect(mailForChat(mail, 'now', ' Here it is. ')).toBe('Noor, now\nOffer\n\nHere it is.')
    expect(mailForChat({ ...mail, subject: '', text: undefined }, 'now')).toBe('Noor, now')
  })
  it('goes below what was being written', () => {
    expect(addToDraft('Look: \n', 'x')).toBe('Look:\n\nx')
    expect(addToDraft('  ', 'x')).toBe('x')
    expect(addToDraft(undefined, 'x')).toBe('x')
  })
})

describe('a chat message for a mail', () => {
  it('quotes somebody else, in the way answers do', () => {
    expect(messageForMail({ text: 'one\n\ntwo', sender: sender(false) }, 'today')).toEqual({
      subject: 'Message from Sanne',
      text: '\n\nOn today, Sanne wrote:\n> one\n>\n> two\n',
    })
  })
  it('leaves your own words as they are', () => {
    expect(messageForMail({ text: 'one', sender: sender(true) }, 'today')).toEqual({
      subject: '',
      text: 'one',
    })
  })
})
