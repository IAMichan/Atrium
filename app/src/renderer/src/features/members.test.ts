import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { AtriumClient } from '@/api/client'
import { setClient } from '@/api/session'
import { askMembers } from './members'

const person = (id: string): { id: string; name: string } => ({ id, name: id })
const members = vi.fn(async () => [person('ann')])

beforeEach(() => {
  vi.useFakeTimers()
  members.mockClear()
  setClient({ members } as unknown as AtriumClient)
})
afterEach(() => void vi.useRealTimers())

it('asks who is in a group again after a while, so somebody new can be mentioned', async () => {
  await askMembers('g1')
  await askMembers('g1')
  expect(members).toHaveBeenCalledTimes(1)
  vi.advanceTimersByTime(60_000)
  members.mockResolvedValueOnce([person('ann'), person('bob')])
  expect(await askMembers('g1')).toHaveLength(2)

  // Without a connection it is who was in it before, and the next time it asks again.
  vi.advanceTimersByTime(60_000)
  members.mockRejectedValueOnce(new Error('offline'))
  expect(await askMembers('g1')).toHaveLength(2)
  expect(await askMembers('g1')).toHaveLength(1)
  expect(members).toHaveBeenCalledTimes(4)
})
