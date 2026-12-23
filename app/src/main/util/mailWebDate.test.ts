import { expect, test } from 'vitest'
import { parseMailDate } from './mailWebDate'

const now = new Date(2026, 11, 23, 14, 0).getTime()
const read = (text: string, lang = 'en-US'): string => {
  const ms = parseMailDate(text, lang, now)
  if (!ms) return ''
  const d = new Date(ms)
  const two = (n: number): string => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}`
}

test.each([
  ['Tue 12/22/2026 10:33 AM', 'en-US', '2026-12-22 10:33'],
  ['Tue 12/1/2026 1:05 PM', 'en-US', '2026-12-01 13:05'],
  ['Tue 12/1/2026 12:05 AM', 'en-US', '2026-12-01 00:05'],
  ['Tue 01/12/2026 13:05', 'en-GB', '2026-12-01 13:05'],
  ['di 22-12-2026 10:33', 'nl-NL', '2026-12-22 10:33'],
  ['di 1-12-2026 9:05', 'nl', '2026-12-01 09:05'],
  ['Di 22.12.2026 10:33', 'de', '2026-12-22 10:33'],
  ['2026-12-22 10:33', 'sv', '2026-12-22 10:33'],
  ['22 dec 2026, 10:33', 'nl', '2026-12-22 10:33'],
  ['Tue, Dec 22, 2026, 10:33 AM', 'en', '2026-12-22 10:33'],
  ['22 déc. 2026, 10:33', 'fr', '2026-12-22 10:33'],
  ['5 juil. 2026, 10:33', 'fr', '2026-07-05 10:33'],
  ['5 mrt', 'nl', '2026-03-05 00:00'],
  ['28 dec', 'nl', '2025-12-28 00:00'],
  ['Gisteren 23:10', 'nl', '2026-12-22 23:10'],
  ['10:33', 'nl', '2026-12-23 10:33'],
  ['10:33 PM', 'en-US', '2026-12-23 22:33'],
  ['ma 08:15', 'nl', '2026-12-21 08:15'],
  ['Mon 8:15 AM', 'en-US', '2026-12-21 08:15'],
  ['Mo 08:15', 'de', '2026-12-21 08:15'],
])('%s (%s)', (text, lang, want) => {
  expect(read(text, lang)).toBe(want)
})

test.each([
  '',
  'soon',
  '99:99',
  '40/40/2026 10:00',
  'Call me at the office 10:33',
  '31-2-2026 10:00',
])('nothing for %s', (text) => {
  expect(read(text, 'nl')).toBe('')
})
