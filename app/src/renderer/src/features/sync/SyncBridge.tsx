import { useEffect } from 'react'
import { getClient } from '@/api/session'
import { useStore } from '@/store'
import { signedInMeanwhile } from './mailSignIns'
import { startSettingsBridge } from './settingsBridge'
import { refreshSyncStatus, useSyncStatus } from './syncState'

/**
 * Keeps the settings the same everywhere (settingsBridge.ts). It does nothing visible. Mounted
 * once, by App.
 */
export function SyncBridge() {
  // Not with the list a browser kept: names and labels in it can be old.
  const loaded = useStore((s) => s.loaded && !s.copied)
  const epoch = useStore((s) => s.epoch)
  // Made-up chats have an empty document: compared with it, everything looks removed elsewhere.
  const sample = useStore((s) => s.sample)

  useEffect(() => {
    if (!loaded) return
    if (sample) return useStore.getState().settingsIn()
    return startSettingsBridge()
  }, [loaded, epoch, sample])

  // Only the app sees whether the page of a web mailbox is signed in; the core keeps the list.
  const todo = useSyncStatus()?.mail_sign_in
  const boxes = useStore((s) => s.mail.boxes)
  const web = useStore((s) => s.mail.web)
  const signedIn = todo ? signedInMeanwhile(todo, boxes, web) : null
  useEffect(() => {
    if (!signedIn) return
    void getClient()
      .syncOptions({ mail_signed_in: signedIn })
      .then(() => refreshSyncStatus())
      .catch(() => undefined)
  }, [signedIn])

  return null
}
