import { useEffect, useState } from 'react'
import { getClient } from '@/api/session'
import type { Stats } from '@/api/types'
import { displayName } from '@/lib/files'
import { later } from '@/lib/later'
import type { Conversation } from '@/lib/merge'
import { num } from '@/lib/stats'

const Details = later(() => import('./Details').then((m) => m.Details))

/** In the details of a chat: how much you two wrote. Counted when someone opens it. */
export function ChatNumbers({ conversation }: { conversation: Conversation }) {
  const [open, setOpen] = useState(false)
  const [stats, setStats] = useState<Stats | null>(null)
  const ids = conversation.chatIds.join(',')
  useEffect(() => {
    if (!open) return
    let alive = true
    getClient()
      .chatStats(ids.split(','))
      .then((s) => alive && setStats(s))
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [open, ids])
  return (
    <section>
      <div className="section-head">
        <h3 className="section-label">Numbers</h3>
        <button
          type="button"
          className="link-btn"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          {open ? 'Hide' : 'Show'}
        </button>
      </div>
      {open &&
        (stats ? (
          <>
            <p className="stat-total">
              <b>{num(stats.total)}</b> messages
            </p>
            {stats.total > 0 && (
              <Details
                stats={stats}
                title={displayName(conversation.title)}
                group={conversation.kind !== 'dm'}
              />
            )}
          </>
        ) : (
          <span className="spinner" role="status" aria-label="Loading" />
        ))}
    </section>
  )
}
