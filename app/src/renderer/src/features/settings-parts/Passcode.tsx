import { Copy } from 'lucide-react'
import { useState } from 'react'
import {
  changePasscode,
  LOCK_AFTER,
  lockNow,
  MIN_LENGTH,
  newRecoveryCode,
  removePasscode,
  setLockAfter,
  setPasscode,
  useLock,
} from '@/lib/appLock'
import { keysOf, showCombo } from '@/lib/hotkeys'
import { isWebVersion } from '@/lib/web'
import { useStore } from '@/store'
import { Buttons, Modal, useAction } from '../dialogs/kit'
import { copyText } from '../messageActions'
import { Group, Row } from './kit'

type Step = 'set' | 'change' | 'off'

const AFTER: Record<(typeof LOCK_AFTER)[number], string> = {
  1: '1 minute',
  5: '5 minutes',
  15: '15 minutes',
  60: '1 hour',
  0: 'Only when I lock it',
}

/** The passcode of this device (lib/appLock.ts). */
export function PasscodeSettings() {
  const { on, after } = useLock()
  const keys = useStore((s) => showCombo(keysOf('lock', s.prefs.hotkeys)))
  const [step, setStep] = useState<Step | null>(null)
  return (
    <Group title="Passcode">
      <Row
        id="app-lock"
        title="Lock Atrium with a passcode"
        hint={
          isWebVersion
            ? 'Atrium asks for it when you open it and after you were away. Only in this browser. Notifications then do not say who wrote. It keeps out who picks up your device, not somebody who can read its files.'
            : 'Atrium asks for it when it starts, after you were away and when your computer was locked. Only on this computer. It keeps out who walks by, not somebody who can read your files.'
        }
      >
        {on ? (
          <>
            <button type="button" className="btn" onClick={() => setStep('change')}>
              Change
            </button>
            <button type="button" className="btn" onClick={() => setStep('off')}>
              Turn off
            </button>
          </>
        ) : (
          <button type="button" className="btn primary" onClick={() => setStep('set')}>
            Set a passcode
          </button>
        )}
      </Row>
      {on && (
        <>
          <Row
            id="lock-after"
            title="Lock by itself"
            hint="After this long without doing anything in Atrium. Not during a call."
          >
            <select
              className="input select"
              aria-label="Lock by itself"
              value={after}
              onChange={(e) => setLockAfter(Number(e.target.value))}
            >
              {LOCK_AFTER.map((minutes) => (
                <option key={minutes} value={minutes}>
                  {AFTER[minutes]}
                </option>
              ))}
            </select>
          </Row>
          <Row title="Lock now" hint={keys && `Or press ${keys}.`}>
            <button type="button" className="btn" onClick={() => void lockNow()}>
              Lock
            </button>
          </Row>
        </>
      )}
      {step === 'set' && <SetDialog onClose={() => setStep(null)} />}
      {step === 'change' && <ChangeDialog onClose={() => setStep(null)} />}
      {step === 'off' && <OffDialog onClose={() => setStep(null)} />}
    </Group>
  )
}

function Secret({
  label,
  value,
  onChange,
}: {
  label: string
  value: string
  onChange: (value: string) => void
}) {
  return (
    <label className="sync-field">
      <span>{label}</span>
      <input
        className="input"
        type="password"
        value={value}
        autoComplete="off"
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  )
}

const TOO_SHORT = `Use at least ${MIN_LENGTH} characters.`
const DIFFERENT = 'The two passcodes are not the same.'
const WRONG = 'That is not your passcode.'

const problemOf = (first: string, second: string): string | null =>
  [...first].length < MIN_LENGTH ? TOO_SHORT : first !== second ? DIFFERENT : null

/** The code comes first and the lock after it, so nobody has a lock without having seen the code. */
function SetDialog({ onClose }: { onClose: () => void }) {
  const [first, setFirst] = useState('')
  const [second, setSecond] = useState('')
  const [code, setCode] = useState('')
  const { busy, error, setError, run } = useAction()
  if (!code)
    return (
      <Modal
        label="Set a passcode"
        title="Set a passcode"
        sub="Numbers, letters or a whole sentence. Longer is harder to guess."
        width={400}
        onClose={onClose}
        error={error}
        onSubmit={() => {
          const problem = problemOf(first, second)
          setError(problem)
          if (!problem) setCode(newRecoveryCode())
        }}
        foot={<Buttons onClose={onClose} label="Next" disabled={!first || !second} />}
      >
        <div className="passcode-fields">
          <Secret label="Passcode" value={first} onChange={setFirst} />
          <Secret label="The same again" value={second} onChange={setSecond} />
        </div>
      </Modal>
    )
  return (
    <Modal
      key="code"
      label="Your recovery code"
      title="Keep this code"
      sub="With it you get back in when you forget your passcode. Atrium shows it only now. Keep it somewhere else than on this device, such as in your password manager."
      width={400}
      onClose={onClose}
      busy={busy}
      error={error}
      onSubmit={() =>
        void run(async () => {
          await setPasscode(first, code)
          onClose()
          useStore.getState().showToast('Atrium now asks for your passcode')
        })
      }
      foot={
        <Buttons onClose={onClose} label="I kept it, turn on" busyLabel="Turning on…" busy={busy} />
      }
    >
      <div className="passcode-code">
        <code>{code}</code>
        <button type="button" className="btn" onClick={() => copyText(code)}>
          <Copy size={14} aria-hidden="true" /> Copy
        </button>
      </div>
    </Modal>
  )
}

function ChangeDialog({ onClose }: { onClose: () => void }) {
  const [old, setOld] = useState('')
  const [first, setFirst] = useState('')
  const [second, setSecond] = useState('')
  const { busy, error, setError, run } = useAction()
  return (
    <Modal
      label="Change passcode"
      title="Change passcode"
      sub="Your recovery code stays the same."
      width={400}
      onClose={onClose}
      busy={busy}
      error={error}
      onSubmit={() => {
        const problem = problemOf(first, second)
        if (problem) return setError(problem)
        void run(async () => {
          if (!(await changePasscode(old, first))) throw new Error(WRONG)
          onClose()
          useStore.getState().showToast('Passcode changed')
        })
      }}
      foot={
        <Buttons
          onClose={onClose}
          label="Change"
          busyLabel="Changing…"
          busy={busy}
          disabled={!old || !first || !second}
        />
      }
    >
      <div className="passcode-fields">
        <Secret label="Passcode you have now" value={old} onChange={setOld} />
        <Secret label="New passcode" value={first} onChange={setFirst} />
        <Secret label="The same again" value={second} onChange={setSecond} />
      </div>
    </Modal>
  )
}

function OffDialog({ onClose }: { onClose: () => void }) {
  const [old, setOld] = useState('')
  const { busy, error, run } = useAction()
  return (
    <Modal
      label="Turn off the passcode"
      title="Turn off the passcode?"
      sub="Whoever uses this device can then open Atrium."
      width={400}
      onClose={onClose}
      busy={busy}
      error={error}
      onSubmit={() =>
        void run(async () => {
          if (!(await removePasscode(old))) throw new Error(WRONG)
          onClose()
          useStore.getState().showToast('Atrium no longer asks for a passcode')
        })
      }
      foot={
        <Buttons
          onClose={onClose}
          label="Turn off"
          busyLabel="Turning off…"
          busy={busy}
          disabled={!old}
        />
      }
    >
      <div className="passcode-fields">
        <Secret label="Passcode you have now" value={old} onChange={setOld} />
      </div>
    </Modal>
  )
}
