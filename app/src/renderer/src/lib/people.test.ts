import { describe, expect, it } from 'vitest'
import { firstNames, matchPeople } from './people'

const people = [{ name: 'José de Vries' }, { name: 'Anouk Vries' }, { name: 'Bram' }]

describe('matchPeople', () => {
  it('finds names whatever the accents, capitals or order of the words', () => {
    expect(matchPeople(people, 'jose')).toEqual([people[0]])
    expect(matchPeople(people, ' vries JOS')).toEqual([people[0]])
    expect(matchPeople(people, 'vries')).toHaveLength(2)
    expect(matchPeople(people, 'x')).toEqual([])
  })
  it('gives everyone without a query', () => {
    expect(matchPeople(people, '  ')).toBe(people)
  })
})

describe('firstNames', () => {
  it('stops after a few names and says how many are left', () => {
    expect(firstNames(['A', 'B'])).toBe('A, B')
    expect(firstNames(['A', 'B', 'C'], 2)).toBe('A, B +1')
    expect(firstNames([])).toBe('')
  })
})
