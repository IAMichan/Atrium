import { useEffect, useRef, useState } from 'react'
import { getClient } from '@/api/session'
import type { Message, MessageRead } from '@/api/types'
import { useStore } from '@/store'

/** In a big group receipts come in by the dozen; one look for all of them is enough. */
const SETTLE = 500

/** Everyone who has read a message and when. Follows receipts that come in while it shows. */
export function useReads(message: Message): { reads: MessageRead[] | null; failure: unknown } {
  const [reads, setReads] = useState<MessageRead[] | null>(null)
  const [failure, setFailure] = useState<unknown>(null)
  const receipts = useStore((s) => s.receipts[message.chat_id])
  const loaded = useRef(false)

  useEffect(() => {
    let open = true
    const load = (): void => {
      getClient()
        .reads(message.id)
        .then(
          (list) => {
            if (!open) return
            loaded.current = true
            setReads(list)
            setFailure(null)
          },
          (error: unknown) => open && setFailure(error),
        )
    }
    const timer = window.setTimeout(load, loaded.current ? SETTLE : 0)
    return () => {
      open = false
      window.clearTimeout(timer)
    }
  }, [message.id, receipts])

  return { reads, failure }
}
