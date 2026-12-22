import { useRef, useState, type ReactNode } from 'react'
import type { Message } from '@/api/types'
import { isLong } from '@/lib/fold'

/** Rows leave the page while you scroll; what was opened has to be open when they come back. */
const opened = new Set<string>()

/** The text of a message. A long one is cut off until you ask for the rest or jump to it. */
export function Foldable(props: { message: Message; open: boolean; children: ReactNode }) {
  const { message, open, children } = props
  const [unfolded, setUnfolded] = useState(() => opened.has(message.id))
  const text = useRef<HTMLSpanElement>(null)
  if (!isLong(message.text)) return <span className="msg-text">{children}</span>

  // A search hit may be in the part that is cut off. It stays open after the flash is gone.
  if (open && !unfolded) {
    opened.add(message.id)
    setUnfolded(true)
  }
  const toggle = (): void => {
    if (unfolded) opened.delete(message.id)
    else opened.add(message.id)
    setUnfolded(!unfolded)
    // Folding from the bottom of a long text would leave you somewhere else in the chat.
    if (unfolded) requestAnimationFrame(() => text.current?.scrollIntoView({ block: 'nearest' }))
  }
  return (
    <>
      <span ref={text} className={unfolded ? 'msg-text' : 'msg-text folded'}>
        {children}
      </span>
      <button type="button" className="msg-fold" aria-expanded={unfolded} onClick={toggle}>
        {unfolded ? 'Show less' : 'Show more'}
      </button>
    </>
  )
}
