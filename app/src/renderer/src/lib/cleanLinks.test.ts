import { describe, expect, it } from 'vitest'
import { cleanLinks, cleanUrl } from './cleanLinks'

describe('cleanUrl', () => {
  it('takes out what follows people and keeps the rest as it was', () => {
    expect(cleanUrl('https://shop.example/p?id=7&utm_source=mail&utm_medium=x')).toBe(
      'https://shop.example/p?id=7',
    )
    expect(cleanUrl('https://news.example/a?fbclid=abc')).toBe('https://news.example/a')
    expect(cleanUrl('https://news.example/a?fbclid=abc#top')).toBe('https://news.example/a#top')
    expect(cleanUrl('https://a.example/?q=a%20b&UTM_Campaign=x')).toBe('https://a.example/?q=a%20b')
  })

  it('leaves a link alone that has nothing of that', () => {
    for (const link of [
      'https://a.example/path',
      'https://a.example/?q=one+two&page=2',
      'https://a.example/#/route?utm_source=x',
      'mailto:someone@example.com?utm_source=x',
      'not a link ?utm_source=x',
    ])
      expect(cleanUrl(link)).toBe(link)
  })

  it('knows names that only follow people on one site', () => {
    expect(cleanUrl('https://youtu.be/abc?si=XYZ&t=42')).toBe('https://youtu.be/abc?t=42')
    expect(cleanUrl('https://open.spotify.com/track/1?si=XYZ')).toBe(
      'https://open.spotify.com/track/1',
    )
    expect(cleanUrl('https://x.com/a/status/1?s=20&t=abc')).toBe('https://x.com/a/status/1')
    // Elsewhere the same names can be what the page needs.
    expect(cleanUrl('https://a.example/watch?si=1&t=2&s=3')).toBe(
      'https://a.example/watch?si=1&t=2&s=3',
    )
  })
})

describe('cleanLinks', () => {
  it('cleans every link in a text and keeps what stands around them', () => {
    expect(
      cleanLinks('Look (https://a.example/x?utm_source=y), and https://b.example/?gclid=1&k=v.'),
    ).toBe('Look (https://a.example/x), and https://b.example/?k=v.')
  })

  it('gives a text without such links back as it is', () => {
    const text = 'See https://a.example/x?page=2 tomorrow?'
    expect(cleanLinks(text)).toBe(text)
  })
})
