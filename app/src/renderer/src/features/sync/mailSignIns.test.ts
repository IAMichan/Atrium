import { describe, expect, it } from 'vitest'
import type { Mailbox } from '@/api/mail'
import type { SyncMailSignIn } from '@/api/types'
import type { MailWebState } from '@shared/ipc'
import { passwordGoesTo, signedInMeanwhile } from './mailSignIns'

const todo = (id: string, extra: Partial<SyncMailSignIn> = {}): SyncMailSignIn => ({
  id,
  kind: 'web',
  provider: 'outlook',
  name: id,
  email: `${id}@org.example`,
  ...extra,
})
const box = (id: string, session_of?: string): Mailbox => ({
  id,
  kind: 'web',
  provider: 'outlook',
  name: id,
  email: `${id}@org.example`,
  position: 1,
  notify: true,
  state: 'web',
  unread: 0,
  session_of,
})
const page = (id: string, status: MailWebState['status']): Record<string, MailWebState> => ({
  [id]: { id, status, unread: null },
})

describe('signedInMeanwhile', () => {
  it('waits for a page that is really signed in', () => {
    expect(signedInMeanwhile([todo('a')], [box('a')], {})).toBeNull()
    expect(signedInMeanwhile([todo('a')], [box('a')], page('a', 'signed_out'))).toBeNull()
    expect(signedInMeanwhile([todo('a')], [box('a')], page('a', 'loading'))).toBeNull()
    expect(signedInMeanwhile([todo('a')], [box('a')], page('a', 'ready'))).toBe('a')
  })

  it('counts a shared mailbox for the one with the sign-in', () => {
    const boxes = [box('a'), box('info', 'a'), box('other')]
    expect(signedInMeanwhile([todo('a')], boxes, page('info', 'ready'))).toBe('a')
    expect(signedInMeanwhile([todo('a')], boxes, page('other', 'ready'))).toBeNull()
  })

  it('leaves a mailbox with a password alone', () => {
    expect(
      signedInMeanwhile([todo('a', { kind: 'imap' })], [box('a')], page('a', 'ready')),
    ).toBeNull()
  })
})

describe('passwordGoesTo', () => {
  it('names the server, and the username when it is another one', () => {
    const imap = todo('a', { kind: 'imap', server: 'mail.org.example', username: 'a@org.example' })
    expect(passwordGoesTo(imap)).toBe('mail.org.example')
    expect(passwordGoesTo({ ...imap, username: 'alex' })).toBe('alex (mail.org.example)')
  })
})
