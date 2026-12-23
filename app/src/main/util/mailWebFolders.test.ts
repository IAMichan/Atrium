import { describe, expect, it } from 'vitest'
import type { MailWebBox } from '../../shared/ipc'
import { foldersOf, readFacts, type FolderFact, type PageFacts } from './mailWebRead'

const owa: MailWebBox = {
  id: 'a',
  name: 'SGPJ',
  provider: 'outlook',
  url: 'https://outlook.office.com/mail/',
  session: 'a',
}
const gmail: MailWebBox = {
  ...owa,
  provider: 'gmail-web',
  url: 'https://mail.google.com/mail/u/0/',
}

const folder = (title: string, more: Partial<FolderFact> = {}): FolderFact => ({
  name: '',
  title,
  label: '',
  text: '',
  icon: '',
  selected: false,
  depth: 1,
  ...more,
})
const page = (folders: FolderFact[], url = owa.url): PageFacts => ({
  url,
  title: 'Mail',
  asksSignIn: false,
  app: true,
  lang: 'nl',
  searching: false,
  tabs: [],
  composing: false,
  folders,
})

describe('foldersOf', () => {
  it('names a folder by its title, without the numbers, and counts what is unread', () => {
    const list = foldersOf(
      owa,
      page([
        folder('Postvak IN - 1.024 items (12 ongelezen)', { selected: true }),
        folder('Verzonden items'),
        folder('Concepten', { label: 'Concepten 3 items' }),
      ]),
    )
    expect(list.map((f) => [f.name, f.unread, f.selected])).toEqual([
      ['Postvak IN', 12, true],
      ['Verzonden items', 0, false],
      ['Concepten', 0, false],
    ])
  })
  it('keeps the order and the depth of the tree, and one of each name', () => {
    const list = foldersOf(
      owa,
      page([
        folder('Favorieten', { depth: 1 }),
        folder('Postvak IN', { depth: 2 }), // in the favourites
        folder('Mappen', { depth: 1 }),
        folder('Postvak IN', { depth: 2 }),
        folder('Sponsors', { depth: 2 }),
        folder('2026', { depth: 3 }),
      ]),
    )
    expect(list.map((f) => [f.name, f.depth])).toEqual([
      ['Postvak IN', 0],
      ['Sponsors', 0],
      ['2026', 1],
    ])
    expect(list.map((f) => f.key)).toEqual(['3|Postvak IN', '4|Sponsors', '5|2026'])
  })
  it('has Gmail folders that open by their address', () => {
    const list = foldersOf(gmail, page([], 'https://mail.google.com/mail/u/0/#sent'))
    expect(list.find((f) => f.selected)).toMatchObject({ key: '#sent', name: 'Sent' })
    expect(list[0]).toMatchObject({ key: '#inbox', name: 'Inbox' })
  })
  it('comes with what is read from the page, only when the mail is there', () => {
    expect(readFacts(owa, page([folder('Postvak IN (3 ongelezen)')])).folders).toHaveLength(1)
    expect(readFacts(owa, { ...page([]), app: false }).folders).toBeUndefined()
  })
})
