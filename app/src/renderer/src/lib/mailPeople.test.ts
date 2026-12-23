import { beforeEach, expect, it, vi } from 'vitest'
import type { Contact } from '@/api/types'
import { contactsOf, isLinked, linkPerson, sameNameContacts } from './mailPeople'

let stored: string | null = null
vi.stubGlobal('localStorage', {
  getItem: () => stored,
  setItem: (_: string, v: string) => (stored = v),
})
beforeEach(() => (stored = null))

const contact = (id: string, display_name: string, handle = '+31 6'): Contact => ({
  id,
  display_name,
  identities: [{ account_id: 'a', network: 'whatsapp', remote_id: id, name: display_name, handle }],
})
const list = [contact('1', 'Noor Visser', 'Noor@Example.com'), contact('2', 'Sanne Verhoef')]

const ids = (found: Contact[]) => found.map((c) => c.id)

it('finds a contact by an address that a network knows', () => {
  expect(ids(contactsOf('noor@example.com', list))).toEqual(['1'])
  expect(contactsOf('sanne@example.com', list)).toEqual([])
})

it('only offers people with the same full name, and remembers every yes', () => {
  const more = [...list, contact('3', 'Sanne Verhoef')]
  expect(ids(sameNameContacts('sanne verhoef', more))).toEqual(['2', '3'])
  expect(sameNameContacts('Sanne', more)).toEqual([])
  linkPerson('Sanne@example.com', '2')
  linkPerson('sanne@example.com', '3')
  expect(isLinked('sanne@example.com')).toBe(true)
  expect(ids(contactsOf('sanne@example.com', more))).toEqual(['2', '3'])
  linkPerson('sanne@example.com', null)
  expect(contactsOf('sanne@example.com', more)).toEqual([])
})

it('reads nothing from damaged storage', () => {
  stored = '{"a@b.c":"1"'
  expect(contactsOf('a@b.c', list)).toEqual([])
})
