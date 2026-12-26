import { describe, expect, it, vi } from 'vitest'
import type { MailInvite, MailRepeats } from '@/api/mail'
import { calendarEvent, isOver, kindText, repeatText, whenText } from './invite'
import { setClockFormat } from './time'

setClockFormat('24')

const at = (day: number, hour: number, minute = 0): number =>
  new Date(2026, 6, day, hour, minute).getTime()
const invite = (patch: Partial<MailInvite>): MailInvite => ({
  message_id: 'e1',
  mailbox_id: 'b1',
  part: '2',
  kind: 'invitation',
  title: 'Planning',
  can_answer: true,
  ...patch,
})

describe('when it is', () => {
  it('shows times of this computer', () => {
    expect(whenText(invite({ start: at(7, 10), end: at(7, 11, 30) }))).toBe(
      'Tuesday 7 July 2026, 10:00 – 11:30',
    )
    expect(whenText(invite({ start: at(7, 22), end: at(8, 1) }))).toBe(
      'Tuesday 7 July 2026, 22:00 – Wednesday 8 July 2026, 01:00',
    )
    expect(whenText(invite({ start: at(7, 10) }))).toBe('Tuesday 7 July 2026, 10:00')
    expect(whenText(invite({}))).toBe('')
  })
  it('shows whole days', () => {
    expect(whenText(invite({ day: '2026-07-07', last_day: '2026-07-07' }))).toBe(
      'Tuesday 7 July 2026, all day',
    )
    expect(whenText(invite({ day: '2026-07-31', last_day: '2026-08-02' }))).toBe(
      'Friday 31 July 2026 – Sunday 2 August 2026',
    )
  })
  it('knows what is over', () => {
    expect(isOver(invite({ start: at(7, 10), end: at(7, 11) }), at(7, 10, 30))).toBe(false)
    expect(isOver(invite({ start: at(7, 10), end: at(7, 11) }), at(7, 12))).toBe(true)
    expect(isOver(invite({ day: '2026-07-07', last_day: '2026-07-07' }), at(7, 23))).toBe(false)
    const repeats: MailRepeats = { every: 'week', interval: 1 }
    expect(isOver(invite({ start: at(7, 10), repeats }), at(20, 12))).toBe(false)
    expect(
      isOver(invite({ start: at(7, 10), repeats: { ...repeats, until: '2026-07-14' } }), at(20, 1)),
    ).toBe(true)
  })
})

it('is not over in the last hour of a day of 25 hours', () => {
  vi.stubEnv('TZ', 'Europe/Amsterdam')
  const day = '2026-10-25'
  expect(isOver(invite({ day, last_day: day }), new Date(2026, 9, 25, 23, 30).getTime())).toBe(
    false,
  )
  vi.unstubAllEnvs()
})

describe('how it repeats', () => {
  it.each<[MailRepeats, string]>([
    [{ every: 'day', interval: 1, count: 5 }, 'Every day, 5 times'],
    [
      { every: 'week', interval: 1, days: ['TU', 'WE'], until: '2027-03-30', except: 2 },
      'Every week on Tuesday and Wednesday, until 30 March 2027, except 2 times',
    ],
    [{ every: 'week', interval: 2 }, 'Every 2 weeks'],
    [{ every: 'month', interval: 1, days: ['TU'], nth: -1 }, 'Every month on the last Tuesday'],
    [{ every: 'month', interval: 3, month_day: 15 }, 'Every 3 months on day 15'],
    [{ every: 'month', interval: 1, month_day: -1 }, 'Every month on the last day'],
    [{ every: 'year', interval: 1 }, 'Every year'],
    [{ every: 'other', interval: 1 }, 'Repeats at moments of its own'],
  ])('%j', (repeats, text) => expect(repeatText(repeats)).toBe(text))
})

it('says what kind of mail it is', () => {
  expect(kindText(invite({ kind: 'change' }))).toBe('Changed invitation')
  expect(kindText(invite({ kind: 'answer', said: 'no', who: { email: 'j@x.nl' } }))).toBe(
    'j@x.nl says no',
  )
})

describe('for the calendar app', () => {
  it('has the end, the place and whole days', () => {
    expect(calendarEvent(invite({ start: 5, end: 9, place: 'Room' }))).toMatchObject({
      start: 5,
      end: 9,
      place: 'Room',
    })
    expect(calendarEvent(invite({ day: '2026-07-07', last_day: '2026-07-08' }))?.days).toEqual({
      first: '2026-07-07',
      last: '2026-07-08',
    })
  })
  it('leaves what repeats to the file', () => {
    expect(calendarEvent(invite({ start: 5, repeats: { every: 'day', interval: 1 } }))).toBeNull()
    expect(calendarEvent(invite({}))).toBeNull()
  })
})
