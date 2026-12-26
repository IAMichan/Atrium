import { useState } from 'react'
import { getClient } from '@/api/session'
import { useHome } from '@/lib/home'
import { useStore } from '@/store'
import { errorMessage } from '../dialogs/kit'

/** In a browser: lets the computer ask the person whether mail may be here. Only there can they say yes. */
export function AskForMail() {
  const ask = useHome((s) => s.ask)
  const [busy, setBusy] = useState(false)
  if (ask !== 'none') return null
  return (
    <button
      className="btn primary"
      type="button"
      disabled={busy}
      onClick={() => {
        setBusy(true)
        getClient()
          .webAskMail()
          .then((r) => useHome.setState({ ask: r.mail_ask }))
          .catch((e: unknown) => useStore.getState().showToast(errorMessage(e), { tone: 'error' }))
          .finally(() => setBusy(false))
      }}
    >
      Ask on your computer
    </button>
  )
}
