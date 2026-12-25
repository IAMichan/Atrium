import { useEffect } from 'react'
import { clearNotification } from '@/lib/notify'
import { dropPile } from '@/lib/piles'
import { useStore } from '@/store'

/** Takes the notification of a chat away once that chat is read, here or on another screen. */
export function useReadNotifications(): void {
  useEffect(
    () =>
      useStore.subscribe((now, before) => {
        if (now.chats === before.chats || now.soloKey) return
        for (const id in now.chats) {
          const chat = now.chats[id]
          const was = before.chats[id]
          if (chat === was || !chat || !was || chat.unread_count > 0 || was.unread_count === 0)
            continue
          dropPile(id)
          clearNotification(id)
        }
      }),
    [],
  )
}
