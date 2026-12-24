import { canStepBack, closeOnTop } from '@/lib/back'
import { isPhone } from '@/lib/screen'
import { follow, placeOf, returnTo, type Place } from '@/lib/trail'
import { useStore } from '@/store'

const MARK = 'atrium-open'
/** How many entries of ours are below the one the tab is at. */
const depth = (): number => {
  const state = history.state as { mark?: string; depth?: number } | null
  return state?.mark === MARK ? (state.depth ?? 1) : 0
}

/**
 * The Back button or gesture of a phone goes one page back: from a mail to the list it was in, from
 * a chat to the page that opened it, and in the end to the list of chats, not out of Atrium. The
 * history of the tab has an entry for every page that Back can go to. They come while the user
 * taps: a browser skips entries that a page adds by itself.
 */
export function followBackButton(): () => void {
  let leaving = false
  let queued = false
  let stopped = false
  let at = depth()
  let last = placeOf(useStore.getState())
  let trail: Place[] = follow([], { view: 'inbox' }, last)

  const keep = (): void => {
    queued = false
    if (stopped) return
    const now = placeOf(useStore.getState())
    trail = follow(trail, last, now)
    last = now
    if (leaving) return
    const wanted = !isPhone() ? 0 : trail.length || Number(canStepBack(useStore.getState()))
    at = depth()
    if (wanted < at) {
      // Closed in the app itself: the extra entries go too.
      leaving = true
      history.go(wanted - at)
    }
    while (at < wanted) history.pushState({ mark: MARK, depth: ++at }, '')
  }
  // One tap can change several things after each other. Only where it ends is a page.
  const later = (): void => {
    if (queued) return
    queued = true
    queueMicrotask(keep)
  }
  const pageBack = (): void => {
    if (closeOnTop()) return
    let place = trail.pop()
    while (place && !returnTo(place)) place = trail.pop()
    last = placeOf(useStore.getState())
  }
  const onPop = (): void => {
    if (leaving) leaving = false
    else if (isPhone()) for (let steps = at - depth(); steps > 0; steps--) pageBack()
    keep()
  }
  window.addEventListener('popstate', onPop)
  // Turning a phone or tablet changes whether it counts as one.
  window.addEventListener('resize', keep)
  const stop = useStore.subscribe(later)
  keep()
  return () => {
    stopped = true
    window.removeEventListener('popstate', onPop)
    window.removeEventListener('resize', keep)
    stop()
  }
}
