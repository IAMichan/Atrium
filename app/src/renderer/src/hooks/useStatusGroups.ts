import { useMemo } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { groupStatuses, isStatusChat, type StatusGroup } from '@/lib/status'
import { useStore } from '@/store'
import { useNow } from './useNow'

/** Everyone's updates of the last day, newest state of the store. */
export function useStatusGroups(): StatusGroup[] {
  const lists = useStore(
    useShallow((s) =>
      Object.values(s.chats)
        .filter(isStatusChat)
        .map((c) => s.messages[c.id]),
    ),
  )
  const seen = useStore((s) => s.statusSeen)
  const now = useNow()
  return useMemo(
    () =>
      groupStatuses(
        lists.flatMap((l) => l ?? []),
        seen,
        now,
      ),
    [lists, seen, now],
  )
}
