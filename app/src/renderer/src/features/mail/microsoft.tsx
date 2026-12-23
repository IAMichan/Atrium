import { useCallback, useEffect, useRef, useState } from 'react'
import type { Mailbox, MicrosoftAsk } from '@/api/mail'
import { getClient } from '@/api/session'
import { td } from '@/lib/i18n'
import { errorMessage } from '../dialogs/kit'

const LOOK_MS = 1000

/**
 * Lets a person sign in at Microsoft in their own browser and waits until that is done. Gives null
 * when they stopped waiting.
 */
export function useMicrosoftSignIn() {
  const [waiting, setWaiting] = useState(false)
  const current = useRef<string | null>(null)

  const stop = useCallback((): void => {
    const id = current.current
    current.current = null
    setWaiting(false)
    if (id)
      void getClient()
        .mail.cancelMicrosoft(id)
        .catch(() => undefined)
  }, [])
  useEffect(() => stop, [stop])

  const signIn = useCallback(async (ask: MicrosoftAsk): Promise<Mailbox | null> => {
    const mail = getClient().mail
    const { id, url } = await mail.startMicrosoft(ask)
    current.current = id
    setWaiting(true)
    window.open(url, '_blank', 'noopener')
    try {
      while (current.current === id) {
        await new Promise((resolve) => setTimeout(resolve, LOOK_MS))
        if (current.current !== id) return null
        const now = await mail.microsoftState(id)
        if (now.state === 'failed') throw new Error(td(now.error ?? 'That did not work'))
        if (now.state === 'done') return now.mailbox ?? null
      }
      return null
    } finally {
      if (current.current === id) {
        current.current = null
        setWaiting(false)
      }
    }
  }, [])

  return { waiting, signIn, stop }
}

/** Signs in again for a mailbox that is there. */
export function MicrosoftAgain({ id, onDone }: { id: string; onDone?: () => void }) {
  const { waiting, signIn, stop } = useMicrosoftSignIn()
  const [error, setError] = useState<string | null>(null)
  const start = (): void => {
    setError(null)
    signIn({ mailbox_id: id })
      .then((box) => box && onDone?.())
      .catch((e: unknown) => setError(errorMessage(e)))
  }
  return (
    <>
      <button type="button" className="btn" onClick={waiting ? stop : start}>
        {waiting ? 'Stop waiting' : 'Sign in with your browser'}
      </button>
      {waiting && <span className="dlg-meta">Finish signing in on the page in your browser.</span>}
      {error && (
        <span className="dlg-meta" role="alert">
          {error}
        </span>
      )}
    </>
  )
}
