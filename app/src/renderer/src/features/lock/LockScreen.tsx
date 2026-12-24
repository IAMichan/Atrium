import { CircleAlert, Eye, EyeOff } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Logo } from '@/components/Logo'
import { unlock, useLock, WaitError } from '@/lib/appLock'
import { isWebVersion } from '@/lib/web'
import { useStore } from '@/store'

/** Seconds until the next try is allowed. */
function useWait(until: number): number {
  const [now, setNow] = useState(() => Date.now())
  const waiting = until > now
  useEffect(() => {
    setNow(Date.now())
    if (until <= Date.now()) return
    const timer = setInterval(() => setNow(Date.now()), 500)
    return () => clearInterval(timer)
  }, [until, waiting])
  return Math.max(0, Math.ceil((until - now) / 1000))
}

export function LockScreen() {
  const locked = useLock((s) => s.locked)
  return locked ? <Locked /> : null
}

function Locked() {
  const until = useLock((s) => s.until)
  const wait = useWait(until)
  const [text, setText] = useState('')
  const [shown, setShown] = useState(false)
  const [forgot, setForgot] = useState(false)
  const [busy, setBusy] = useState(false)
  const [wrong, setWrong] = useState(false)
  const field = useRef<HTMLInputElement>(null)

  // Ready to type, also when you come back to the window or the time to wait is over.
  const waiting = wait > 0
  useEffect(() => {
    const focus = (): void => field.current?.focus()
    focus()
    window.addEventListener('focus', focus)
    return () => window.removeEventListener('focus', focus)
  }, [waiting, busy, forgot])

  const submit = async (): Promise<void> => {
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
      if (!found) setWrong(true)
    } catch (error) {
      if (!(error instanceof WaitError)) setWrong(true)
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
          void submit()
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
          {!forgot && (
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
        <button className="btn primary" type="submit" disabled={busy || waiting || !text}>
          {busy ? 'Unlocking…' : 'Unlock'}
        </button>
        <div className="lock-says" role="alert">
          {waiting ? (
            <p className="sproblem">
              <CircleAlert size={14} aria-hidden="true" />
              {`Too many wrong tries. Try again in ${wait} s.`}
            </p>
          ) : (
            wrong && (
              <p className="sproblem">
                <CircleAlert size={14} aria-hidden="true" />
                {forgot ? 'That is not the recovery code.' : 'That is not the passcode.'}
              </p>
            )
          )}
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
