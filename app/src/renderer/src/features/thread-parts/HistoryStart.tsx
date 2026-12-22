import { useEffect, useRef, useState } from 'react'
import type { Conversation } from '@/lib/merge'
import { joinNames, networkInfo } from '@/lib/networks'
import { useStore } from '@/store'

/** Start before the top is in view, so scrolling goes on without a stop. */
const AHEAD = '900px 0px 0px'

/**
 * Above the oldest message that is stored here. Comes into view when someone scrolls up, and then
 * gets more from the network by itself, until the real start of the conversation.
 */
export function HistoryStart({ conversation }: { conversation: Conversation }) {
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle')
  const [near, setNear] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const networks = useStore((s) => s.networks)
  const ended = useStore((s) => conversation.chatIds.every((id) => s.historyEnd[id]))

  useEffect(() => {
    const el = root.current
    if (!el || ended) return
    const watcher = new IntersectionObserver(([entry]) => setNear(!!entry?.isIntersecting), {
      root: el.closest('.timeline'),
      rootMargin: AHEAD,
    })
    watcher.observe(el)
    return () => watcher.disconnect()
  }, [ended])

  const get = (): void => {
    setState('busy')
    useStore
      .getState()
      .loadHistory(conversation.key)
      .then(
        () => setState('idle'),
        () => setState('failed'), // the phone is off, or the account is not connected
      )
  }
  const latest = useRef(get)
  useEffect(() => {
    latest.current = get
  })
  useEffect(() => {
    if (!near || ended || state !== 'idle') return
    // A moment, so that jumping through chats does not ask the network for each of them.
    const timer = window.setTimeout(() => latest.current(), 350)
    return () => window.clearTimeout(timer)
  }, [near, ended, state])

  if (ended) {
    return (
      <div className="separator notice timeline-start">This is the start of the conversation</div>
    )
  }
  const names = joinNames(conversation.networks.map((id) => networkInfo(networks, id).name))
  return (
    <div ref={root} className="separator notice timeline-start" role="status">
      {state === 'failed' ? (
        <button type="button" className="btn" onClick={get}>
          Could not get older messages. Try again
        </button>
      ) : (
        <>
          <span className="spinner" aria-hidden="true" /> {`Getting older messages from ${names}…`}
        </>
      )}
    </div>
  )
}
