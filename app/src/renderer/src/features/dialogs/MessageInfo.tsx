import type { Message } from '@/api/types'
import { displayName } from '@/lib/files'
import { gist } from '@/lib/moments'
import { formatClock, formatDayLabel, formatMoment, formatSpan } from '@/lib/time'
import { useStore } from '@/store'
import { useMembers } from '../members'
import { PeopleList } from '../thread-parts/PeopleList'
import { useReads } from '../thread-parts/useReads'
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
  const { reads, failure } = useReads(message)
  const inGroup = useStore((s) => s.chats[message.chat_id]?.kind === 'group')
  const { people } = useMembers(inGroup ? message.chat_id : null)
  const live = useStore(
    (s) => s.messages[message.chat_id]?.find((m) => m.id === message.id) ?? message,
  )
  const now = Date.now()

  const error = failure ? errorMessage(failure, 'Could not load who read this.') : null
  // Someone who left can still be among the readers; then the number of members says nothing.
  const others = people?.filter((p) => !p.is_me && p.id !== live.sender.id).length ?? 0
  const count = reads?.length ?? 0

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
      {reads === null && !error && <Loading />}
      {reads && reads.length > 0 && (
        <>
          <h3 className="info-head">
            Read by <span>{others >= count ? `${count} of ${others}` : count}</span>
          </h3>
          <PeopleList
            rows={reads.map((r) => ({
              key: r.person_id,
              id: r.person_id,
              name: r.name,
              avatar_url: r.avatar_url,
              end: <time>{r.read_at ? formatMoment(r.read_at, now) : 'time unknown'}</time>,
            }))}
          />
        </>
      )}
      {reads?.length === 0 && !live.sender.is_me && !error && (
        <Empty>The network did not say who else read this.</Empty>
      )}
    </Modal>
  )
}
