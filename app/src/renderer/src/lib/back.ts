import { useStore } from '@/store'
import { mailBeside } from '@/store/selectors'
import type { AppState } from '@/store/types'

/** What lies over a page, and closes before the page does. */
const onTop = (s: AppState): boolean =>
  !!s.sheet ||
  !!s.lightbox ||
  s.paletteOpen ||
  !!s.dialog ||
  (s.view === 'inbox' && s.selected.length > 0)

/** True while something lies over the list of chats that a step back takes away. */
export function canStepBack(s: AppState): boolean {
  if (s.soloKey) return false
  return onTop(s) || s.view !== 'inbox' || !!s.activeKey || !!s.communityFilter || mailBeside(s)
}

/** Closes a menu, a dialog or a panel over the page. Returns false when there is none. */
export function closeOnTop(): boolean {
  const s = useStore.getState()
  if (onTop(s)) return s.closeOverlays()
  if (s.view !== 'inbox' || !s.activeKey) return false
  if (s.selection) s.setSelection(null)
  else if (s.side) useStore.setState({ side: null })
  else if (s.panelOpen) useStore.setState({ panelOpen: false })
  else return false
  return true
}
