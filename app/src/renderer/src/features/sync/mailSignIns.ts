import type { Mailbox } from '@/api/mail'
import type { SyncMailSignIn } from '@/api/types'
import type { MailWebState } from '@shared/ipc'

/**
 * A web mailbox that the core lists as "sign in here" and whose page is signed in by now. One that
 * shares the sign-in of another counts for that one.
 */
export function signedInMeanwhile(
  todo: readonly SyncMailSignIn[],
  boxes: readonly Mailbox[],
  web: Record<string, MailWebState>,
): string | null {
  for (const t of todo) {
    if (t.kind !== 'web') continue
    const pages = boxes.filter((b) => b.id === t.id || b.session_of === t.id)
    if (pages.some((b) => web[b.id]?.status === 'ready')) return t.id
  }
  return null
}

/** Where a password goes, for the person to check before typing it. */
export function passwordGoesTo(box: SyncMailSignIn): string {
  const server = box.server ?? box.email
  return box.username && box.username !== box.email ? `${box.username} (${server})` : server
}
