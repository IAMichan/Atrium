import { useEffect, useState } from 'react'
import type { UpdateState } from '@shared/ipc'

/** The update state of the app; null outside the desktop app. */
export function useUpdate(): UpdateState | null {
  const [state, setState] = useState<UpdateState | null>(null)
  useEffect(() => {
    const bridge = window.atrium
    if (typeof bridge?.onUpdateState !== 'function') return
    let pushed = false
    const stop = bridge.onUpdateState((next) => {
      pushed = true
      setState(next)
    })
    // An answer that was asked before a newer push must not overwrite it.
    void bridge.getUpdateState().then((first) => !pushed && setState(first))
    return stop
  }, [])
  return state
}
