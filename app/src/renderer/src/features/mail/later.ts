import { useStore } from '@/store'
import { IN_PAGE } from '@/store/mail'
import { webMailOf } from '@/lib/mail'
import { formatWake } from '@/lib/time'

const DAY = 86_400_000

/** Asks until when, and takes the mails out of the inbox. */
export function askSnooze(ids: readonly string[]): void {
  const { openDialog, snoozeMail, showToast } = useStore.getState()
  const own = ids.filter((id) => !webMailOf(id))
  if (own.length < ids.length) showToast(IN_PAGE, { tone: 'error' })
  if (own.length === 0) return
  openDialog({
    type: 'mail-when',
    title: own.length === 1 ? 'When do you want this mail back?' : 'When do you want these back?',
    sub: 'It leaves the inbox and comes back on top, as unread. Only Atrium knows this: in other mail programs it stays where it is.',
    action: 'Snooze',
    run: (at) => void snoozeMail(own, at),
  })
}

/** Whole days until a moment, for the reminders of the core. */
export const daysUntil = (at: number, now: number): number =>
  Math.min(365, Math.max(1, Math.round((at - now) / DAY)))

export const REMIND_DAYS = [2, 3, 7, 14] as const

export function askRemind(run: (days: number) => void): void {
  useStore.getState().openDialog({
    type: 'mail-when',
    title: 'When do you want to be reminded?',
    sub: 'Only when nobody answers before that day.',
    action: 'Remind me',
    run: (at) => run(daysUntil(at, Date.now())),
  })
}

export const goesOut = (at: number, now: number): string =>
  at <= now ? 'Goes out now' : `Goes out ${formatWake(at, now)}`
