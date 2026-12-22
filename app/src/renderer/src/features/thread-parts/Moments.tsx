import { File as FileIcon, Image as ImageIcon, Link2 } from 'lucide-react'
import { memo, useState } from 'react'
import { displayName } from '@/lib/files'
import type { Moment } from '@/lib/moments'
import { formatClock, formatDayLabel } from '@/lib/time'

interface Props {
  moments: Moment[]
  /** Position of the moment that is being read. */
  current: number
  now: number
  onJump: (moment: Moment) => void
}

/** Lines beside the timeline, one per moment. Pointing at one shows what was said there. */
export const Moments = memo(function Moments({ moments, current, now, onJump }: Props) {
  const [shown, setShown] = useState<number | null>(null)
  const open = shown === null ? undefined : moments[shown]
  if (moments.length < 3) return null
  return (
    <nav
      className="moments"
      aria-label="Moments in this chat"
      onPointerLeave={() => setShown(null)}
      onKeyDown={(event) => {
        if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
        event.preventDefault()
        event.stopPropagation()
        const buttons = [...event.currentTarget.querySelectorAll('button')]
        const at = buttons.indexOf(document.activeElement as HTMLButtonElement)
        buttons[at + (event.key === 'ArrowDown' ? 1 : -1)]?.focus()
      }}
    >
      {moments.map((m, i) => {
        const when = `${formatDayLabel(m.at, now)} ${formatClock(m.at)}`
        return (
          <button
            key={m.id}
            type="button"
            className="moment"
            data-size={m.count >= 40 ? 3 : m.count >= 10 ? 2 : 1}
            data-near={shown === null ? undefined : Math.min(3, Math.abs(i - shown))}
            aria-current={i === current || undefined}
            aria-label={`${when}, ${displayName(m.title)}`}
            tabIndex={i === current ? 0 : -1}
            onPointerEnter={() => setShown(i)}
            onFocus={(e) => e.currentTarget.matches(':focus-visible') && setShown(i)}
            onBlur={() => setShown(null)}
            onClick={() => onJump(m)}
          >
            <span />
            {i === shown && open && (
              <span
                className={`moment-card ${i > moments.length / 2 ? 'up' : ''}`}
                aria-hidden="true"
              >
                <b className="truncate">{displayName(open.title)}</b>
                {open.preview && <span>{displayName(open.preview)}</span>}
                <span className="moment-facts">
                  <time>{when}</time>
                  <span>{open.count === 1 ? '1 message' : `${open.count} messages`}</span>
                  {open.photos > 0 && (
                    <span>
                      <ImageIcon size={12} /> {open.photos}
                    </span>
                  )}
                  {open.links > 0 && (
                    <span>
                      <Link2 size={12} /> {open.links}
                    </span>
                  )}
                  {open.files > 0 && (
                    <span>
                      <FileIcon size={12} /> {open.files}
                    </span>
                  )}
                </span>
              </span>
            )}
          </button>
        )
      })}
    </nav>
  )
})
