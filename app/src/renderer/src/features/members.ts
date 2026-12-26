import { useCallback, useEffect, useState } from 'react'
import { getClient } from '@/api/session'
import type { Person } from '@/api/types'

const cache = new Map<string, Person[]>()

export interface Members {
  people: Person[] | undefined
  failed: boolean
  reload: () => void
}

/** Who is in a group. Kept for the session so the header and the panel ask only once. */
export function useMembers(chatId: string | null): Members {
  const [people, setPeople] = useState<Person[] | undefined>(chatId ? cache.get(chatId) : undefined)
  const [failed, setFailed] = useState(false)
  const [round, setRound] = useState(0)

  useEffect(() => {
    if (!chatId) return
    let live = true
    setPeople(cache.get(chatId))
    setFailed(false)
    getClient()
      .members(chatId)
      .then(
        (list) => {
          cache.set(chatId, list)
          if (live) setPeople(list)
        },
        () => live && setFailed(true),
      )
    return () => {
      live = false
    }
  }, [chatId, round])

  const reload = useCallback(() => setRound((n) => n + 1), [])
  return { people, failed, reload }
}

/** Opening a chat again after this time asks who is in it now: people come and go. */
const MEMBERS_TTL_MS = 60_000
const asked = new Map<string, { at: number; people: Promise<Person[]> }>()

/** Who is in a group, for mentions. */
export function askMembers(chatId: string): Promise<Person[]> {
  const known = asked.get(chatId)
  if (known && Date.now() - known.at < MEMBERS_TTL_MS) return known.people
  const ask = { at: Date.now(), people: getClient().members(chatId) }
  asked.set(chatId, ask)
  ask.people.catch(() => {
    if (asked.get(chatId) !== ask) return
    // Better who was in it before than nobody; the next time it asks again.
    if (known) asked.set(chatId, known)
    else asked.delete(chatId)
  })
  return known ? ask.people.catch(() => known.people) : ask.people
}
