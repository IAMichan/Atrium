import { afterEach, describe, expect, it, vi } from 'vitest'
import { label } from '@/testing/fixtures'
import { colorName, isLabelQuiet, LABEL_COLORS, labelsOf } from './labels'

afterEach(() => vi.unstubAllEnvs())

// Monday 15 June 2026 is day 1; 0 is Sunday.
const at = (day: number, h: number, m = 0): number => new Date(2026, 5, 14 + day, h, m).getTime()

const weekdays = [1, 2, 3, 4, 5]

describe('isLabelQuiet', () => {
  it('is never quiet without hours or snooze', () => {
    expect(isLabelQuiet(label('a'), at(1, 3))).toBe(false)
  })

  it('is quiet while snoozed, and awake again at the wake time', () => {
    const l = label('a', { snoozed_until: at(1, 12) })
    expect(isLabelQuiet(l, at(1, 11, 59))).toBe(true)
    expect(isLabelQuiet(l, at(1, 12))).toBe(false)
  })

  it('a snooze beats active hours', () => {
    const l = label('a', {
      snoozed_until: at(1, 12),
      hours: { days: weekdays, from: '09:00', to: '17:00' },
    })
    expect(isLabelQuiet(l, at(1, 10))).toBe(true)
  })

  describe('working hours on weekdays 09:00-17:00', () => {
    const l = label('a', { hours: { days: weekdays, from: '09:00', to: '17:00' } })
    it.each([
      [at(1, 8, 59), true],
      [at(1, 9), false],
      [at(1, 16, 59), false],
      [at(1, 17), true],
      [at(6, 12), true],
      [at(0, 12), true],
    ])('%#', (now, quiet) => {
      expect(isLabelQuiet(l, now)).toBe(quiet)
    })
  })

  describe('hours past midnight, Friday 22:00 to 02:00', () => {
    const l = label('a', { hours: { days: [5], from: '22:00', to: '02:00' } })
    it.each([
      ['Friday 21:59', at(5, 21, 59), true],
      ['Friday 22:00', at(5, 22), false],
      ['Friday 23:59', at(5, 23, 59), false],
      ['Saturday 00:00 belongs to Friday', at(6, 0), false],
      ['Saturday 01:59', at(6, 1, 59), false],
      ['Saturday 02:00', at(6, 2), true],
      ['Saturday 22:30 is not a Saturday shift', at(6, 22, 30), true],
      ['Friday 01:00 belongs to Thursday', at(5, 1), true],
    ])('%s', (_name, now, quiet) => {
      expect(isLabelQuiet(l, now)).toBe(quiet)
    })
  })

  it('handles Sunday night into Monday (wraps the week)', () => {
    const l = label('a', { hours: { days: [0], from: '23:00', to: '03:00' } })
    expect(isLabelQuiet(l, at(1, 1))).toBe(false)
    expect(isLabelQuiet(l, at(0, 23, 30))).toBe(false)
    expect(isLabelQuiet(l, at(1, 23, 30))).toBe(true)
  })

  it('with no days it is always quiet', () => {
    const l = label('a', { hours: { days: [], from: '09:00', to: '17:00' } })
    expect(isLabelQuiet(l, at(1, 12))).toBe(true)
  })

  it('uses the local zone of the user', () => {
    vi.stubEnv('TZ', 'America/New_York')
    const l = label('a', { hours: { days: weekdays, from: '09:00', to: '17:00' } })
    expect(isLabelQuiet(l, at(1, 10))).toBe(false)
    expect(isLabelQuiet(l, at(1, 18))).toBe(true)
  })
})

describe('colorName', () => {
  it('has a word of its own for every colour', () => {
    const names = LABEL_COLORS.map(colorName)
    expect(new Set(names).size).toBe(LABEL_COLORS.length)
    for (const name of names) expect(name).not.toMatch(/^#|own colour/)
  })

  it('also says something about a colour from elsewhere', () => {
    expect(colorName('#123456')).toBe('Your own colour')
  })
})

describe('labelsOf', () => {
  const all = {
    a: label('a', { name: 'Work', position: 1 }),
    b: label('b', { name: 'Family', position: 0 }),
    c: label('c', { name: 'Alpha', position: 1 }),
  }

  it('sorts by position, then name, and skips unknown ids', () => {
    expect(labelsOf(['a', 'x', 'b', 'c'], all).map((l) => l.id)).toEqual(['b', 'c', 'a'])
  })

  it('returns an empty list for no ids', () => {
    expect(labelsOf([], all)).toEqual([])
  })
})
