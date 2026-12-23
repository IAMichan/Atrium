import { canStepBack, stepBack } from '@/lib/back'
import { isPhone } from '@/lib/screen'
import { useStore } from '@/store'

const MARK = 'atrium-open'
const marked = (): boolean => (history.state as { mark?: string } | null)?.mark === MARK

/**
 * The Back button or gesture of a phone goes from a chat to the list, not out of Atrium. While
 * something is open there is one extra entry in the history of the tab; Back uses it up.
 */
export function followBackButton(): () => void {
  let leaving = false
  const keep = (): void => {
    if (leaving) return
    const wanted = isPhone() && canStepBack(useStore.getState())
    if (wanted && !marked()) history.pushState({ mark: MARK }, '')
    else if (!wanted && marked()) {
      // Closed in the app itself: the extra entry goes too.
      leaving = true
      history.back()
    }
  }
  const onPop = (): void => {
    if (leaving) leaving = false
    else if (isPhone() && !marked()) stepBack()
    keep()
  }
  window.addEventListener('popstate', onPop)
  // Turning a phone or tablet changes whether it counts as one.
  window.addEventListener('resize', keep)
  const stop = useStore.subscribe(keep)
  keep()
  return () => {
    window.removeEventListener('popstate', onPop)
    window.removeEventListener('resize', keep)
    stop()
  }
}
