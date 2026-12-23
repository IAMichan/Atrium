import { useState } from 'react'
import type { DialogState } from '@/store/types'
import { Buttons, Modal, closeDialog, useAction } from '../dialogs/kit'
import { WhenPicker } from '../dialogs/When'

/** Asks for a moment: to send later, put mail off or be reminded. */
export function WhenDialog({ ask }: { ask: Extract<DialogState, { type: 'mail-when' }> }) {
  const [at, setAt] = useState<number | null>(ask.at ?? null)
  const { busy, error, run } = useAction()
  const go = (when: number): void =>
    void run(async () => {
      await ask.run(when)
      closeDialog()
    })
  return (
    <Modal
      label={ask.title}
      title={ask.title}
      sub={ask.sub}
      width={400}
      onClose={closeDialog}
      onSubmit={() => at && at > Date.now() && go(at)}
      busy={busy}
      error={error}
      foot={<Buttons onClose={closeDialog} label={ask.action} busy={busy} disabled={!at} />}
    >
      <WhenPicker value={at} onChange={setAt} onCommit={go} />
    </Modal>
  )
}
