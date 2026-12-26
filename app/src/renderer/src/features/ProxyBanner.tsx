import { useEffect, useState } from 'react'
import { useStore } from '@/store'

/**
 * Says why nothing arrives while the keyring cannot open the proxy. Atrium does not connect
 * directly by itself: that would show the networks the address of this computer.
 */
export function ProxyBanner() {
  // A change of the proxy starts the core again, so that is when to look again.
  const status = useStore((s) => s.coreStatus)
  const [locked, setLocked] = useState(false)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!window.atrium?.retryProxy) return // a browser has a proxy of its own
    void window.atrium.getDesktopSettings().then(
      (s) => setLocked(s.proxyLocked),
      () => undefined,
    )
  }, [status])

  if (!locked) return null

  const retry = async (): Promise<void> => {
    setBusy(true)
    try {
      const { proxyLocked } = await window.atrium!.retryProxy()
      setLocked(proxyLocked)
      if (proxyLocked)
        useStore
          .getState()
          .showToast('Your proxy is still locked. Unlock your keychain and start Atrium again.', {
            tone: 'error',
          })
    } catch {
      useStore.getState().showToast('That did not work. Try again.', { tone: 'error' })
    }
    setBusy(false)
  }
  const goWithout = async (): Promise<void> => {
    setBusy(true)
    try {
      setLocked((await window.atrium!.setDesktopSettings({ proxy: '' })).proxyLocked)
    } catch {
      // Cancelled in the question of the system, so it stays offline.
    }
    setBusy(false)
  }

  return (
    <div className="banner proxy-banner" role="status">
      <span>
        Atrium is offline: your keychain is locked, so it cannot open your proxy. Your chats are
        still here.
      </span>
      <button className="btn primary" type="button" disabled={busy} onClick={() => void retry()}>
        Try again
      </button>
      <button className="btn" type="button" disabled={busy} onClick={() => void goWithout()}>
        Remove the proxy
      </button>
    </div>
  )
}
