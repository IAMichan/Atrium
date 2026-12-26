import { afterEach, describe, expect, it } from 'vitest'
import {
  addDays,
  dayDiff,
  formatFileSize,
  formatMoment,
  formatRelative,
  formatSpan,
  formatUntil,
  formatWake,
  pastDays,
  setClockFormat,
  snoozePresets,
} from './time'

const at = (text: string): number => new Date(text).getTime()

afterEach(() => setClockFormat('24'))

describe('the choices for later', () => {
  const choices = (now: string): string[] =>
    snoozePresets(at(now)).map((p) => `${p.id} ${formatWake(p.at, at(now))}`)

  it('gives three hours from now, tomorrow and Monday', () => {
    expect(choices('2026-12-23T10:10')).toEqual([
      'later-today at 13:30',
      'tomorrow tomorrow at 09:00',
      'next-week Monday at 09:00',
    ])
    // On a Monday it is the next one.
    expect(snoozePresets(at('2026-12-21T10:00')).at(-1)?.at).toBe(at('2026-12-28T09:00'))
  })

  it('stays within today in the evening, and never lies in the past', () => {
    expect(choices('2026-12-23T22:10')[0]).toBe('later-today at 23:30')
    for (const now of ['2026-12-23T23:30', '2026-12-23T23:59'])
      expect(choices(now)).toEqual(['tomorrow tomorrow at 09:00', 'next-week Monday at 09:00'])
    for (let now = at('2026-12-23T00:00'); now < at('2026-12-24T01:00'); now += 7 * 60_000)
      for (const p of snoozePresets(now)) expect(p.at).toBeGreaterThan(now)
  })

  it('keeps nine in the morning when the clock changes', () => {
    expect(snoozePresets(at('2026-03-28T12:00')).find((p) => p.id === 'tomorrow')?.at).toBe(
      at('2026-03-29T09:00'),
    )
  })
})

describe('days', () => {
  it('counts them by the calendar, also when the clock changes', () => {
    expect(dayDiff(at('2026-03-28T23:59'), at('2026-03-29T00:01'))).toBe(1)
    expect(dayDiff(at('2026-10-24T12:00'), at('2026-10-31T12:00'))).toBe(7)
    expect(addDays(at('2026-10-24T12:00'), 1)).toBe(at('2026-10-25T12:00'))
  })

  it('goes back to the last day of a shorter month', () => {
    const back = (now: string): string[] =>
      pastDays(at(now)).map((p) => new Date(p.at + 12 * 3_600_000).toISOString().slice(0, 10))
    expect(back('2026-05-15T10:00')).toEqual([
      '2026-05-14',
      '2026-05-08',
      '2026-04-15',
      '2025-05-15',
    ])
    expect(back('2026-03-31T10:00')[2]).toBe('2026-02-28')
    expect(back('2026-01-31T10:00')[2]).toBe('2025-12-31')
    expect(back('2028-02-29T10:00')[3]).toBe('2027-02-28')
  })
})

describe('how a time is written', () => {
  const now = at('2026-12-23T10:00')

  it('is shorter the closer it is', () => {
    const list = [
      ['2026-12-23T09:59:30', 'now'],
      ['2026-12-23T09:01', '59m'],
      ['2026-12-23T00:30', '00:30'],
      ['2026-12-22T23:00', 'Yesterday'],
      ['2026-12-17T10:00', 'Thu'],
      ['2026-12-16T10:00', '16 Dec'],
      ['2025-12-16T10:00', '16 Dec 2025'],
    ] as const
    for (const [when, text] of list) expect(formatRelative(at(when), now)).toBe(text)
    expect(formatMoment(at('2026-12-22T14:12'), now)).toBe('yesterday 14:12')
  })

  it('says when something comes', () => {
    expect(formatWake(at('2027-01-04T09:00'), now)).toBe('on 4 January at 09:00')
    expect(formatUntil(at('2026-12-23T15:30'), now)).toBe('15:30')
    expect(formatUntil(at('2026-12-24T09:00'), now)).toBe('tomorrow at 09:00')
  })

  it('follows the clock that was chosen', () => {
    setClockFormat('12')
    expect(formatUntil(at('2026-12-23T00:05'), now)).toBe('12:05 AM')
  })

  it('writes a length of time and a size', () => {
    expect([400, 90_000, 7_200_000, 86_400_000, 172_800_000].map(formatSpan)).toEqual([
      '1 s',
      '1 min',
      '2 h',
      '1 day',
      '2 days',
    ])
    expect([1023, 2048, 1_572_864].map(formatFileSize)).toEqual(['1023 B', '2 kB', '1.5 MB'])
  })
})
