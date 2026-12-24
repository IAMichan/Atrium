import { useStore } from '@/store'
import { usePhone } from './useNarrow'

/** How large the photo of a row between the chats is; 52 is also in styles/small.css. */
export function useFaceSize(): number {
  const compact = useStore((s) => s.prefs.compact)
  const phone = usePhone()
  return compact ? 28 : phone ? 52 : 40
}
