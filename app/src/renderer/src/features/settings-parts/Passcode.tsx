import { Copy } from 'lucide-react'
import { useEffect, useRef, useState, type Ref } from 'react'
import {
  changePasscode,
  type Digits,
  LOCK_AFTER,
  lockNow,
  MIN_LENGTH,
  newRecoveryCode,
  removePasscode,
  setBiometrics,
  setLockAfter,
  setPasscode,
  useLock,
} from '@/lib/appLock'
import { biometricsName, hasBiometrics } from '@/lib/biometrics'
import { keysOf, showCombo } from '@/lib/hotkeys'
import { isWebVersion } from '@/lib/web'
import { useStore } from '@/store'
import { Buttons, Modal, useAction } from '../dialogs/kit'
import { DigitField } from '../lock/DigitField'
import { copyText } from '../messageActions'
import { Group, Problem, Row, Segmented, Switch } from './kit'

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
          <Biometrics />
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

/** Only where the device has it. */
function Biometrics() {
  const bio = useLock((s) => s.bio)
  const [there, setThere] = useState(false)
  const { busy, run, error } = useAction()
  useEffect(() => {
    let live = true
    void hasBiometrics().then((yes) => live && setThere(yes))
    return () => {
      live = false
    }
  }, [])
  if (!there && !bio) return null
  return (
    <>
      <Switch
        id="lock-biometrics"
        title={`Unlock with ${biometricsName()}`}
        hint="Faster than typing. Your passcode keeps working. Your device does the looking, and only tells Atrium yes or no."
        checked={bio}
        disabled={busy}
        onChange={(on) =>
          void run(async () => {
            if (!(await setBiometrics(on)))
              throw new Error('Your device did not confirm it. Try again.')
          })
        }
      />
      {error && (
        <div className="srow">
          <Problem text={error} />
        </div>
      )}
    </>
  )
}

const KINDS: { value: Digits; label: string }[] = [
  { value: 4, label: '4 digits' },
  { value: 6, label: '6 digits' },
  { value: 0, label: 'Own choice' },
]

/** The new passcode, twice. */
function NewSecret({
  start,
  label,
  digits,
  first,
  second,
  onDigits,
  onFirst,
  onSecond,
}: {
  start?: boolean
  label: string
  digits: Digits
  first: string
  second: string
  onDigits: (digits: Digits) => void
  onFirst: (value: string) => void
  onSecond: (value: string) => void
}) {
  const again = useRef<HTMLInputElement>(null)
  return (
    <>
      <Segmented
        label="Kind of passcode"
        value={digits}
        options={KINDS}
        onChange={(next) => {
          onDigits(next)
          onFirst('')
          onSecond('')
        }}
      />
      <Secret
        first={start}
        label={label}
        digits={digits}
        value={first}
        onChange={onFirst}
        onFull={() => again.current?.focus()}
      />
      <Secret
        ref={again}
        label="The same again"
        digits={digits}
        value={second}
        onChange={onSecond}
      />
    </>
  )
}

function Secret({
  ref,
  first,
  label,
  digits,
  onFull,
  value,
  onChange,
}: {
  ref?: Ref<HTMLInputElement>
  /** The dialog starts here. */
  first?: boolean
  label: string
  digits: Digits
  value: string
  onChange: (value: string) => void
  onFull?: () => void
}) {
  return (
    <label className="sync-field">
      <span>{label}</span>
      {digits ? (
        <DigitField
          ref={ref}
          first={first}
          digits={digits}
          value={value}
          label={label}
          onChange={onChange}
          onFull={onFull}
        />
      ) : (
        <input
          ref={ref}
          data-autofocus={first ? '' : undefined}
          className="input"
          type="password"
          value={value}
          autoComplete="off"
          onChange={(e) => onChange(e.target.value)}
        />
      )}
    </label>
  )
}

const TOO_SHORT = `Use at least ${MIN_LENGTH} characters.`
const DIFFERENT = 'The two passcodes are not the same.'
const WRONG = 'That is not your passcode.'

const problemOf = (first: string, second: string, digits: Digits): string | null =>
  digits > 0 && first.length < digits
    ? 'Fill in every digit.'
    : [...first].length < MIN_LENGTH
      ? TOO_SHORT
      : first !== second
        ? DIFFERENT
        : null

/** The code comes first and the lock after it, so nobody has a lock without having seen the code. */
function SetDialog({ onClose }: { onClose: () => void }) {
  const [first, setFirst] = useState('')
  const [second, setSecond] = useState('')
  const [code, setCode] = useState('')
  const [digits, setDigits] = useState<Digits>(6)
  const { busy, error, setError, run } = useAction()
  if (!code)
    return (
      <Modal
        label="Set a passcode"
        title="Set a passcode"
        sub="You type it to see your chats. Six digits are harder to guess than four, and a sentence of your own is harder still."
        width={400}
        onClose={onClose}
        error={error}
        onSubmit={() => {
          const problem = problemOf(first, second, digits)
          setError(problem)
          if (!problem) setCode(newRecoveryCode())
        }}
        foot={<Buttons onClose={onClose} label="Next" disabled={!first || !second} />}
      >
        <div className="passcode-fields">
          <NewSecret
            start
            label="Passcode"
            {...{ digits, first, second }}
            onDigits={setDigits}
            onFirst={setFirst}
            onSecond={setSecond}
          />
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
          await setPasscode(first, code, digits)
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
  const now = useLock((s) => s.digits)
  const [digits, setDigits] = useState(now)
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
        const problem = problemOf(first, second, digits)
        if (problem) return setError(problem)
        void run(async () => {
          if (!(await changePasscode(old, first, digits))) throw new Error(WRONG)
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
        <Secret first label="Passcode you have now" digits={now} value={old} onChange={setOld} />
        <NewSecret
          label="New passcode"
          {...{ digits, first, second }}
          onDigits={setDigits}
          onFirst={setFirst}
          onSecond={setSecond}
        />
      </div>
    </Modal>
  )
}

function OffDialog({ onClose }: { onClose: () => void }) {
  const now = useLock((s) => s.digits)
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
        <Secret first label="Passcode you have now" digits={now} value={old} onChange={setOld} />
      </div>
    </Modal>
  )
}
