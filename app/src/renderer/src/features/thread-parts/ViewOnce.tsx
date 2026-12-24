import { Eye, EyeOff } from 'lucide-react'
import type { Message } from '@/api/types'
import { useStore } from '@/store'

export const isViewOnce = (message: Message): boolean => message.kind === 'view_once'

/** A photo, video or voice message that opens once. Only on the phone, unless Atrium kept it. */
export function ViewOnceCard({ message }: { message: Message }) {
  if (!isViewOnce(message) || message.deleted) return null
  return (
    <div className="view-once">
      <span className="contact-icon" aria-hidden="true">
        <EyeOff size={18} />
      </span>
      <span className="contact-name">
        <b>View-once message</b>
        <span>{subtitle(message)}</span>
      </span>
      {message.kept && (
        <button
          type="button"
          className="show-deleted"
          aria-label="Show the view-once message"
          onClick={() => useStore.getState().openDialog({ type: 'deleted', message })}
        >
          <Eye size={13} aria-hidden="true" /> Show
        </button>
      )}
    </div>
  )
}

function subtitle(message: Message): string {
  if (message.kept) return 'Kept by Atrium'
  return message.sender.is_me ? 'Sent by you' : 'Open it on your phone'
}
