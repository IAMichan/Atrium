import { Check, Copy, Download } from 'lucide-react'
import { useMemo, useState } from 'react'
import { getClient } from '@/api/session'
import { Modal, useAction } from '../dialogs/kit'
import { refreshSyncStatus, useSyncStatus } from './syncState'

/** The 14 groups of a recovery key; the last one is a checksum. */
export const groupsOf = (key: string): string[] => key.split('-').filter(Boolean)

const WARNING =
  'If you lose this key and every signed-in computer, nobody can recover your synced data. Not you, not the server owner, not us.'

function fileText(key: string, passwordless: boolean): string {
  return [
    'Atrium recovery key',
    '',
    key,
    '',
    'Keep this file somewhere safe, away from this computer if you can.',
    ...(passwordless
      ? [
          'It unlocks your Atrium account on a new computer, after you confirm your email address.',
          'Do not share it.',
        ]
      : [
          'It can set a new password for your Atrium account if you forget the old one.',
          'Anyone who has it and knows your account name can do the same, so do not share it.',
        ]),
    '',
    'It protects your synced settings only. Your network accounts (Signal, WhatsApp and so on)',
    'are separate and are not affected by it.',
    '',
  ].join('\n')
}

interface Props {
  recoveryKey: string
  /** Shown above the key, for example "Your account is ready". */
  intro?: string
  onClose: () => void
}

/**
 * Shows a recovery key once and makes sure it was saved: the person has to copy or
 * save it and then type one group of it back. "Later" is possible, and leaves a
 * quiet note in the settings until the key is confirmed.
 */
export function RecoveryKeyDialog({ recoveryKey, intro, onClose }: Props) {
  const passwordless = useSyncStatus()?.method === 'infaris'
  const groups = useMemo(() => groupsOf(recoveryKey), [recoveryKey])
  // One of the real groups, not the checksum, chosen at random for this showing.
  const index = useMemo(() => Math.floor(Math.random() * Math.max(groups.length - 1, 1)), [groups])
  const [typed, setTyped] = useState('')
  const [saved, setSaved] = useState(false)
  const [copied, setCopied] = useState(false)
  const { busy, error, setError, run } = useAction()

  const copy = (): void => {
    void navigator.clipboard
      .writeText(recoveryKey)
      .then(() => {
        setCopied(true)
        setSaved(true)
      })
      .catch(() => setError('Could not copy. Select the key and copy it by hand.'))
  }
  const save = (): void => {
    const url = URL.createObjectURL(
      new Blob([fileText(recoveryKey, passwordless)], { type: 'text/plain' }),
    )
    const a = document.createElement('a')
    a.href = url
    a.download = 'atrium-recovery-key.txt'
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
    setSaved(true)
  }
  const matches =
    typed
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '') === groups[index]

  const confirm = (): void => {
    if (!matches)
      return setError(`That is not group ${index + 1} of the key. Check it and try again.`)
    void run(async () => {
      await getClient().syncConfirmRecoveryKey()
      await refreshSyncStatus()
      onClose()
    })
  }

  return (
    <Modal
      label="Recovery key"
      title="Save your recovery key"
      sub={intro}
      width={520}
      onClose={onClose}
      onSubmit={confirm}
      busy={busy}
      error={error}
      foot={
        <>
          <button className="btn" type="button" onClick={onClose}>
            Later
          </button>
          <button className="btn primary" type="submit" disabled={busy || !typed.trim()}>
            <Check size={14} aria-hidden="true" /> I saved it
          </button>
        </>
      }
    >
      <p className="sync-note">
        {passwordless
          ? 'This key unlocks your data on a new computer. It is shown only now.'
          : 'The recovery key sets a new password if you forget yours. It is shown only now.'}
      </p>
      <div className="sync-key" aria-label="Recovery key" role="group">
        {groups.map((g, i) => (
          <code key={i} className={i === groups.length - 1 ? 'check' : undefined}>
            {g}
          </code>
        ))}
      </div>
      <div className="sync-actions">
        <button className="btn" type="button" onClick={copy}>
          <Copy size={14} aria-hidden="true" /> {copied ? 'Copied' : 'Copy'}
        </button>
        <button className="btn" type="button" onClick={save}>
          <Download size={14} aria-hidden="true" /> Save as file
        </button>
      </div>
      <p className="sync-warn">{WARNING}</p>
      <label className="dlg-label">
        {saved ? 'Type group' : 'Copy or save the key first, then type group'} {index + 1} to
        confirm
        <input
          className="input sync-mono"
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          placeholder="XXXX"
          maxLength={9}
          spellCheck={false}
          autoComplete="off"
          disabled={!saved}
          data-autofocus
        />
      </label>
    </Modal>
  )
}
