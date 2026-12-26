import { hapticError } from '@/lib/haptics'
import { CircleAlert, Eye, EyeOff, ScanFace } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Logo } from '@/components/Logo'
import { unlock, unlockWithBiometrics, useLock, WaitError } from '@/lib/appLock'
import { biometricsName } from '@/lib/biometrics'
import { isWebVersion } from '@/lib/web'
import { useStore } from '@/store'
import { DigitField } from './DigitField'

const secondsTo = (until: number): number => Math.max(0, Math.ceil((until - Date.now()) / 1000))

/** Seconds until the next try is allowed, and how many that were at first. */
function useWait(until: number): [now: number, first: number] {
  const [now, setNow] = useState(() => Date.now())
  const [first, setFirst] = useState(() => secondsTo(until))
  const waiting = until > now
  useEffect(() => setFirst(secondsTo(until)), [until])
  useEffect(() => {
    setNow(Date.now())
    if (until <= Date.now()) return
    const timer = setInterval(() => setNow(Date.now()), 500)
    return () => clearInterval(timer)
  }, [until, waiting])
  return [Math.max(0, Math.ceil((until - now) / 1000)), first]
}

export function LockScreen() {
  const locked = useLock((s) => s.locked)
  return locked ? <Locked /> : null
}

function Locked() {
  const { until, digits, bio, starting } = useLock()
  const [wait, firstWait] = useWait(until)
  const [text, setText] = useState('')
  const [shown, setShown] = useState(false)
  const [forgot, setForgot] = useState(false)
  const [busy, setBusy] = useState(false)
  const [wrong, setWrong] = useState(false)
  const fail = (): void => {
    hapticError()
    setWrong(true)
  }
  const field = useRef<HTMLInputElement>(null)
  const looking = useRef(false)
  const boxes = digits > 0 && !forgot

  // Ready to type, also when you come back to the window or the time to wait is over.
  const waiting = wait > 0
  useEffect(() => {
    const focus = (): void => field.current?.focus()
    focus()
    window.addEventListener('focus', focus)
    return () => window.removeEventListener('focus', focus)
  }, [waiting, busy, forgot])

  const look = useCallback(async (): Promise<void> => {
    if (looking.current) return
    looking.current = true
    await unlockWithBiometrics()
    looking.current = false
  }, [])
  // The person just opened Atrium, so ask at once. After that only when they click: a question that
  // comes up by itself is in the way of somebody who locked it to leave.
  useEffect(() => {
    if (bio && starting && document.hasFocus()) void look()
  }, [bio, starting, look])

  const submit = async (text: string): Promise<void> => {
    if (busy || waiting || !text) return
    setBusy(true)
    setWrong(false)
    try {
      const found = await unlock(text)
      if (found === 'code') {
        const s = useStore.getState()
        if (!s.soloKey) s.openSettings('privacy', 'app-lock')
        s.showToast(
          'Atrium no longer asks for a passcode. You can set a new one in Settings, Privacy.',
        )
      }
      if (!found) fail()
    } catch (error) {
      if (!(error instanceof WaitError)) fail()
    }
    setText('')
    setBusy(false)
  }

  return (
    <div className="lock" role="dialog" aria-modal="true" aria-label="Atrium is locked">
      <div className="titlebar" />
      <form
        className="lock-card"
        onSubmit={(e) => {
          e.preventDefault()
          void submit(text)
        }}
      >
        <Logo size={56} />
        <h1>Atrium is locked</h1>
        <p>
          {forgot
            ? 'Type the recovery code you got when you set the passcode. Atrium then opens and forgets the passcode.'
            : 'Your chats go on behind it.'}
        </p>
        <div className="lock-field" data-wrong={wrong || undefined}>
          {boxes ? (
            <DigitField
              ref={field}
              digits={digits}
              value={text}
              label="Passcode"
              invalid={wrong}
              disabled={waiting}
              onChange={(next) => {
                if (busy) return
                setText(next)
                setWrong(false)
              }}
              onFull={(full) => void submit(full)}
            />
          ) : (
            <input
              ref={field}
              className="input"
              type={shown || forgot ? 'text' : 'password'}
              value={text}
              disabled={busy || waiting}
              placeholder={forgot ? 'Recovery code' : 'Passcode'}
              aria-label={forgot ? 'Recovery code' : 'Passcode'}
              aria-invalid={wrong}
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              onChange={(e) => {
                setText(e.target.value)
                setWrong(false)
              }}
            />
          )}
          {!forgot && !boxes && (
            <button
              type="button"
              className="icon-btn small"
              aria-label={shown ? 'Hide the passcode' : 'Show the passcode'}
              onClick={() => {
                setShown(!shown)
                field.current?.focus()
              }}
            >
              {shown ? <EyeOff size={16} /> : <Eye size={16} />}
            </button>
          )}
        </div>
        {!boxes && (
          <button className="btn primary" type="submit" disabled={busy || waiting || !text}>
            {busy ? 'Unlocking…' : 'Unlock'}
          </button>
        )}
        {bio && !forgot && (
          <button type="button" className="btn" onClick={() => void look()}>
            <ScanFace size={18} aria-hidden="true" />
            {`Unlock with ${biometricsName()}`}
          </button>
        )}
        <div className="lock-says">
          {waiting && (
            <p className="sproblem">
              <CircleAlert size={14} aria-hidden="true" />
              {`Too many wrong tries. Try again in ${wait} s.`}
            </p>
          )}
          <div role="alert">
            {waiting ? (
              // Once: a screen reader would otherwise say every second that goes by.
              <span className="sr-only">
                {`Too many wrong tries. Try again in ${firstWait} s.`}
              </span>
            ) : (
              wrong && (
                <p className="sproblem">
                  <CircleAlert size={14} aria-hidden="true" />
                  {forgot ? 'That is not the recovery code.' : 'That is not the passcode.'}
                </p>
              )
            )}
          </div>
        </div>
        <button
          type="button"
          className="lock-link"
          onClick={() => {
            setForgot(!forgot)
            setText('')
            setWrong(false)
          }}
        >
          {forgot ? 'Use the passcode' : 'Forgot your passcode?'}
        </button>
        {forgot && isWebVersion && (
          <button
            type="button"
            className="lock-link"
            onClick={() => void import('@/web/runtime').then((m) => m.signOutOfBrowser())}
          >
            No code either? Sign out of this browser
          </button>
        )}
      </form>
    </div>
  )
}
