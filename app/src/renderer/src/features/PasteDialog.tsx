import { openShared } from '@/lib/sharedIn'
import { readClipboard } from '@/web/shared'
import { closeDialog, Modal, useAction } from './dialogs/kit'

/** The last step of the shortcut on an iPhone: it copied what was shared, and opened this. */
export function PasteDialog() {
  const { busy, error, run } = useAction()
  const paste = (): void =>
    void run(async () => {
      const shared = await readClipboard()
      if (shared.files.length === 0 && !shared.text.trim())
        throw new Error('There is nothing to paste')
      openShared(shared)
    }, 'Could not paste. Allow it when your phone asks.')
  return (
    <Modal
      label="Send to a chat"
      title="Send to a chat"
      sub="Paste what you shared, and then choose the chat."
      width={420}
      onClose={closeDialog}
      onSubmit={paste}
      busy={busy}
      error={error}
      foot={
        <>
          <button type="button" className="btn" onClick={closeDialog}>
            Cancel
          </button>
          <button type="submit" className="btn primary" disabled={busy} data-autofocus>
            Paste
          </button>
        </>
      }
    >
      {null}
    </Modal>
  )
}
