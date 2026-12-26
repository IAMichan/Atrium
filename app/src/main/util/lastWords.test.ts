import { expect, it } from 'vitest'
import { lastWords } from './lastWords'

it('finds the reason between the lines of the log', () => {
  const log = '{"level":"info","message":"Starting"}\natriumd: open database: disk is full\n'
  expect(lastWords(log)).toBe('open database: disk is full')
  expect(lastWords('atriumd: one\r\natriumd: two\r\n')).toBe('two')
})

it('does not take a line of the log for it', () => {
  expect(lastWords('{"message":"atriumd: no"}\npanic: x\n')).toBeNull()
})
