import { useEffect } from 'react'
import type { MailWebBox } from '@shared/ipc'
import { getClient } from '@/api/session'
import { flushMailDrafts } from '@/lib/mailDrafts'
import { loadMailFiles, loadMailPages } from '@/lib/mailFiles'
import { followMailLinks } from '@/lib/mailLinks'
import { isWebVersion } from '@/lib/web'
import { useStore } from '@/store'
import { openMailto } from './compose'
import { mailArrived } from './ready'

/** Coming back to Atrium looks for new mail, but not again within this time. */
const BACK_MS = 60_000

/** Keeps the web mailboxes in the desktop shell in step. Only in the main window. */
export function MailBridge(): null {
  const loaded = useStore((s) => s.mail.loaded)
  // As one text: a new unread count is no reason to tell the shell anything.
  const boxes = useStore((s) =>
    JSON.stringify(
      s.mail.boxes
        .filter((b) => b.kind === 'web')
        .map<MailWebBox>((b, _, web) => ({
          id: b.id,
          name: b.name,
          provider: b.provider as MailWebBox['provider'],
          url: b.url ?? '',
          session: b.session_of || b.id,
          // A shared mailbox opens with the sign-in of another one.
          account: (web.find((other) => other.id === b.session_of) ?? b).email,
        })),
    ),
  )
  const settings = useStore((s) => s.mail.webSettings)

  // Never before the list is known: a mailbox that is missing loses its sign-in.
  useEffect(() => {
    if (!loaded) return
    window.atrium
      ?.mailWebSync?.(JSON.parse(boxes) as MailWebBox[], settings)
      .catch((error: unknown) => console.error('Could not set up the web mailboxes', error))
  }, [loaded, boxes, settings])

  useEffect(
    () => window.atrium?.onMailWebState?.((state) => useStore.getState().mailWebState(state)),
    [],
  )

  useEffect(
    () =>
      window.atrium?.onMailWebRecent?.(({ id, ...recent }) => {
        // An older core has no place for it, and then the page is the only place to see it.
        getClient()
          .mail.putRecent(id, recent)
          .catch(() => undefined)
      }),
    [],
  )

  useEffect(() => {
    let last = Date.now()
    const look = (): void => {
      last = Date.now()
      const { boxes, webSettings } = useStore.getState().mail
      if (boxes.some((b) => b.kind === 'imap'))
        getClient()
          .mail.refresh({ role: 'inbox' })
          .catch(() => undefined)
      // Who chose "Never" wants no pages that open by themselves.
      if (webSettings.checkMinutes > 0 && boxes.some((b) => b.kind === 'web'))
        window.atrium?.mailWebCheck?.()
    }
    const back = (): void => {
      if (Date.now() - last >= BACK_MS) look()
    }
    window.addEventListener('focus', back)
    window.addEventListener('online', look)
    return () => {
      window.removeEventListener('focus', back)
      window.removeEventListener('online', look)
    }
  }, [])

  useEffect(
    () =>
      useStore.subscribe((s, old) => {
        if (s.mail.arrived !== old.mail.arrived) void mailArrived(s.mail.arrived)
      }),
    [],
  )

  useEffect(() => {
    let waiting: string[] = []
    const open = (url: string): void => {
      // At the start of Atrium the mailboxes come a moment later.
      if (useStore.getState().mail.loaded) return openMailto(url)
      waiting.push(url)
      // In a browser mail can be off or away. Its page says so, and this mail opens when it is there.
      if (isWebVersion) useStore.getState().openMail()
    }
    const stopLoading = useStore.subscribe((s, before) => {
      if (!s.mail.loaded || before.mail.loaded) return
      const urls = waiting
      waiting = []
      urls.forEach(openMailto)
    })
    const stop = window.atrium?.onMailto?.(open) ?? followMailLinks(open)
    return () => {
      stopLoading()
      stop()
    }
  }, [])

  useEffect(() => {
    const { drafts } = useStore.getState().mail
    void loadMailFiles(drafts.map((d) => d.id)).then((found) => {
      if (found.size === 0) return
      useStore.setState((s) => ({
        mail: {
          ...s.mail,
          drafts: s.mail.drafts.map((d) =>
            found.has(d.id) && d.files.length === 0 ? { ...d, files: found.get(d.id) ?? [] } : d,
          ),
        },
      }))
    })
    void loadMailPages(drafts.map((d) => d.id)).then((found) => {
      if (!drafts.some((d) => d.rich)) return
      useStore.setState((s) => ({
        mail: {
          ...s.mail,
          // Without its page a draft goes on with its text.
          drafts: s.mail.drafts.map((d) =>
            d.rich && d.html === undefined ? { ...d, html: found.get(d.id), rich: false } : d,
          ),
        },
      }))
    })
    window.addEventListener('beforeunload', flushMailDrafts)
    return () => window.removeEventListener('beforeunload', flushMailDrafts)
  }, [])
  return null
}
