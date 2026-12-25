import { expect, it } from 'vitest'
import { parseMailto } from './mail'
import { mailLinkIn } from './mailLinks'

it('reads the mail link that a browser opened Atrium with', () => {
  const link = 'mailto:ann@example.com?subject=50%25%20off%20%26%20more'
  const found = mailLinkIn(`#mailto=${encodeURIComponent(link)}`)
  expect(found).toBe(link)
  expect(parseMailto(found ?? '')).toMatchObject({
    to: [{ email: 'ann@example.com' }],
    subject: '50% off & more',
  })
})

it('leaves other addresses alone', () => {
  for (const hash of ['', '#paste', '#chat=1', '#mailto=', '#mailto=%E0%A4%A'])
    expect(mailLinkIn(hash)).toBeNull()
})
