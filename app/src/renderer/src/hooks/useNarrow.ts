import { useSyncExternalStore } from 'react'
import { PHONE_QUERY } from '@/lib/screen'

/** Below this width the details and side panels become sheets over the conversation. */
export const NARROW_QUERY = '(max-width: 1180px)'

function mediaHook(media: string): () => boolean {
  const subscribe = (notify: () => void): (() => void) => {
    const query = window.matchMedia(media)
    query.addEventListener('change', notify)
    return () => query.removeEventListener('change', notify)
  }
  const read = (): boolean => window.matchMedia(media).matches
  return () => useSyncExternalStore(subscribe, read, () => false)
}

/** True while the window is too narrow to put a panel next to the conversation. */
export const useNarrow = mediaHook(NARROW_QUERY)

/** True while there is room for one thing at a time, as on a phone. */
export const usePhone = mediaHook(PHONE_QUERY)
