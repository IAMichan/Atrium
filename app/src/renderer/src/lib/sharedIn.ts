import { td } from '@/lib/i18n'
import { useStore } from '@/store'

/** What came from the share menu of a computer or phone. */
export interface SharedIn {
  files: File[]
  text?: string
  problem?: string
}

/** Runs it when the chats are there: at the start of Atrium they come a moment later. */
export function whenLoaded(run: () => void): void {
  if (useStore.getState().loaded) return run()
  const stop = useStore.subscribe((s) => {
    if (!s.loaded) return
    stop()
    run()
  })
}

/** Asks which chat it goes to. Nothing is sent: it opens there, in the message field. */
export function openShared({ files, text = '', problem }: SharedIn): void {
  whenLoaded(() => {
    const { openDialog, showToast } = useStore.getState()
    if (problem) showToast(td(problem), { tone: 'error' })
    else if (files.length > 0) openDialog({ type: 'mail-share', share: { files, text } })
    else if (text.trim()) openDialog({ type: 'mail-share', share: { text } })
  })
}
