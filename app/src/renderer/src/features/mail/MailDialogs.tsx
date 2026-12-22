import { Download } from 'lucide-react'
import { Dialog } from '@/components/Dialog'
import { useStore } from '@/store'
import { closeDialog } from '../dialogs/kit'
import { AddMailbox } from './AddMailbox'
import { EditMailbox } from './EditMailbox'

/** The dialogs of the mail part, opened with `openDialog` like all others. */
export function MailDialogs() {
  const dialog = useStore((s) => (s.dialog?.type.startsWith('mail-') ? s.dialog : null))
  switch (dialog?.type) {
    case 'mail-add':
      return <AddMailbox ask={dialog.ask} />
    case 'mail-edit':
      return <EditMailbox id={dialog.id} />
    case 'mail-picture':
      return (
        <Dialog label={dialog.name} width={1100} onClose={closeDialog}>
          <div className="mail-picture">
            <img src={dialog.url} alt={dialog.name} />
          </div>
          <footer className="dlg-foot">
            <span className="dlg-extra truncate">{dialog.name}</span>
            <button className="btn" onClick={dialog.save}>
              <Download size={15} aria-hidden="true" /> Download
            </button>
            <button className="btn primary" onClick={closeDialog}>
              Close
            </button>
          </footer>
        </Dialog>
      )
    default:
      return null
  }
}
