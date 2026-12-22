import { useEffect, useState } from 'react'
import { getClient } from '@/api/session'
import type { Message, MessageRead } from '@/api/types'
import { Avatar } from '@/components/Avatar'
import { displayName } from '@/lib/files'
import { gist } from '@/lib/moments'
import { formatClock, formatDayLabel, formatMoment, formatSpan } from '@/lib/time'
import { useStore } from '@/store'
import { closeDialog, Empty, errorMessage, Loading, Modal } from './kit'

const STATE = {
  pending: 'Sending',
  sent: 'Sent, not delivered yet',
  delivered: 'Delivered, not read yet',
  read: 'Read',
  failed: 'Not sent',
}

/** When a message was sent and changed, and who read it at what time. */
export function MessageInfoDialog({ message }: { message: Message }) {
  const [reads, setReads] = useState<MessageRead[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  // A receipt that comes in while this is open shows at once.
  const receipts = useStore((s) => s.receipts[message.chat_id])
  const live = useStore(
    (s) => s.messages[message.chat_id]?.find((m) => m.id === message.id) ?? message,
  )
  const now = Date.now()

  useEffect(() => {
    let open = true
    getClient()
      .reads(message.id)
      .then((list) => open && setReads(list))
      .catch((e: unknown) => {
        if (!open) return
        setReads([])
        setError(errorMessage(e, 'Could not load who read this.'))
      })
    return () => {
      open = false
    }
  }, [message.id, receipts])

  const full = (ts: number): string => `${formatDayLabel(ts, now)} ${formatClock(ts)}`
  return (
    <Modal
      label="Message info"
      title="Message info"
      sub={<span className="info-quote">{displayName(gist(live))}</span>}
      width={420}
      onClose={closeDialog}
      onSubmit={closeDialog}
      error={error}
      foot={
        <button type="submit" className="btn primary">
          Done
        </button>
      }
    >
      <dl className="info-facts">
        <dt>{live.sender.is_me ? 'Sent' : `From ${displayName(live.sender.name)}`}</dt>
        <dd>{full(live.timestamp)}</dd>
        {live.edited_at && (
          <>
            <dt>Edited</dt>
            <dd>
              {full(live.edited_at)}, after {formatSpan(live.edited_at - live.timestamp)}
            </dd>
          </>
        )}
        {live.sender.is_me && (reads?.length ?? 0) === 0 && (
          <>
            <dt>State</dt>
            <dd>{STATE[live.status]}</dd>
          </>
        )}
      </dl>
      {reads === null && <Loading />}
      {reads && reads.length > 0 && (
        <>
          <h3 className="info-head">Read by</h3>
          <ul className="info-reads">
            {reads.map((r) => (
              <li key={r.person_id}>
                <Avatar name={r.name} seed={r.person_id} url={r.avatar_url} size={28} />
                <span className="truncate">
                  <bdi>{displayName(r.name) || 'Unknown'}</bdi>
                </span>
                <time>{r.read_at ? formatMoment(r.read_at, now) : 'time unknown'}</time>
              </li>
            ))}
          </ul>
        </>
      )}
      {reads?.length === 0 && !live.sender.is_me && !error && (
        <Empty>The network did not say who else read this.</Empty>
      )}
    </Modal>
  )
}
