import type { Cookie } from 'electron'
import { describe, expect, it } from 'vitest'
import { lastingCookie } from './cookies'

const cookie = (more: Partial<Cookie>): Cookie => ({
  name: '__Host-session',
  value: 'v',
  domain: 'www.snapchat.com',
  hostOnly: true,
  path: '/',
  secure: true,
  httpOnly: true,
  session: true,
  sameSite: 'lax',
  ...more,
})

describe('lastingCookie', () => {
  it('gives a session cookie an end, and changes nothing else', () => {
    expect(lastingCookie(cookie({}), 1000)).toEqual({
      url: 'https://www.snapchat.com/',
      name: '__Host-session',
      value: 'v',
      path: '/',
      secure: true,
      httpOnly: true,
      sameSite: 'lax',
      expirationDate: 1 + 30 * 24 * 60 * 60,
    })
  })
  it('keeps the domain of a cookie for more hosts', () => {
    const details = lastingCookie(cookie({ domain: '.snapchat.com', hostOnly: false }), 0)
    expect(details).toMatchObject({ url: 'https://snapchat.com/', domain: '.snapchat.com' })
  })
  it('leaves lasting cookies and other sites alone', () => {
    expect(lastingCookie(cookie({ session: false }), 0)).toBeNull()
    expect(lastingCookie(cookie({ domain: 'accounts.google.com' }), 0)).toBeNull()
    expect(lastingCookie(cookie({ domain: 'notsnapchat.com' }), 0)).toBeNull()
  })
})
