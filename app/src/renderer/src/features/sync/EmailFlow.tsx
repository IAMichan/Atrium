import { ChevronRight, KeyRound, Laptop } from 'lucide-react'
import { useEffect, useState } from 'react'
import { ApiError } from '@/api/client'
import { getClient } from '@/api/session'
import type { SyncCodeSent } from '@/api/types'
import { useStore } from '@/store'
import { AuthCard, Field, PairWait, Problem, useSubmit } from './authKit'
import { loadStartOver, saveStartOver, type StartOverNote } from './forms'
import { platformLabel } from './server'
import { refreshSyncStatus } from './syncState'

type Step = 'email' | 'code' | 'create' | 'unlock' | 'key' | 'approve' | 'lost'

/** How long to wait before another mail can be asked for, in seconds. */
const RESEND = 30

interface Props {
  server: string
  /** The server only makes accounts for people with an invite code. */
  invite?: boolean
  /** False when only invited addresses get a code. */
  open?: boolean
  /** Signing in again on a computer that knows its account: this address, and no new account. */
  address?: string
  /** In the browser version: only signing in, so there is no making or clearing of an account. */
  browser?: boolean
  onRecoveryKey?: (key: string, intro: string) => void
  /** Leads to the form for accounts that still have a password. */
  onPassword?: () => void
}

/**
 * Signing in with a code by email (Infaris Auth). There is no choice between making an account
 * and signing in: the address decides. The code says who you are; your data is unlocked by
 * another computer or by the recovery key.
 */
export function EmailFlow({
  server,
  invite,
  open = true,
  address,
  browser,
  onRecoveryKey,
  onPassword,
}: Props) {
  const [step, setStep] = useState<Step>('email')
  const [email, setEmail] = useState(address ?? '')
  const [sent, setSent] = useState<SyncCodeSent | null>(null)
  const [code, setCode] = useState('')
  const [inviteCode, setInviteCode] = useState('')
  const [key, setKey] = useState('')
  const { busy, error, setError, run } = useSubmit()

  const go = (next: Step): void => {
    setError(null)
    setStep(next)
  }
  /** Runs a step that needs the confirmed address. When that ran out, it starts again. */
  const confirmed = (action: () => Promise<void>): Promise<void> =>
    run(async () => {
      try {
        await action()
      } catch (e) {
        if (e instanceof ApiError && e.code === 'sync_identity_needed') {
          setCode('')
          setStep('email')
        }
        throw e
      }
    })

  const send = (): Promise<void> =>
    run(async () => {
      setSent(await getClient().syncEmailStart({ server, email: email.trim() }))
      setCode('')
      setStep('code')
    })
  const create = async (): Promise<void> => {
    const { recovery_key } = await getClient().syncEmailCreate(inviteCode.trim() || undefined)
    onRecoveryKey?.(recovery_key, 'Your account is ready. One more step.')
    await refreshSyncStatus()
  }
  const verify = (value: string): Promise<void> =>
    confirmed(async () => {
      let exists: boolean
      try {
        exists = (await getClient().syncEmailVerify(value)).exists
      } catch (e) {
        setCode('')
        throw e
      }
      if (exists) return setStep('unlock')
      if (address)
        throw new Error('This account is no longer on the server. Sign out to make a new one.')
      setStep('create')
      if (!invite) await create()
    })
  const unlock = (): Promise<void> =>
    confirmed(async () => {
      await getClient().syncEmailUnlock(key)
      await refreshSyncStatus()
      if (!browser) useStore.getState().showToast('Signed in. Your settings are on their way.')
    })
  const ask = (): Promise<void> =>
    confirmed(async () => {
      await getClient().syncPairStart({ server: '', user: '', label: platformLabel() })
      setStep('approve')
    })

  const problem = error && <Problem text={error} />
  const submit =
    (action: () => Promise<void>) =>
    (e: React.FormEvent): void => {
      e.preventDefault()
      void action()
    }

  switch (step) {
    case 'email':
      return (
        <AuthCard
          title={
            address
              ? 'Sign in again'
              : browser
                ? 'Sign in to Atrium'
                : 'Sign in or create an account'
          }
          sub={
            address
              ? 'We email you a code to check that it is you.'
              : browser
                ? 'Your chats, through your own computer.'
                : 'Your settings and labels, on all your computers. No password needed.'
          }
        >
          <form className="sync-form" onSubmit={submit(send)} noValidate>
            <Field
              label="Email address"
              hint={open ? undefined : 'This server only lets invited addresses in.'}
            >
              <input
                className="input"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                autoComplete="email"
                spellCheck={false}
                readOnly={!!address}
                autoFocus={!address}
              />
            </Field>
            {problem}
            <button className="btn primary" type="submit" disabled={busy || !email.trim()}>
              {busy ? 'Sending a code…' : 'Continue'}
            </button>
            {onPassword && (
              <div className="auth-links">
                <button type="button" onClick={onPassword}>
                  I have an account with a password
                </button>
              </div>
            )}
          </form>
        </AuthCard>
      )

    case 'code':
      return (
        <AuthCard
          title="Check your email"
          sub={
            <>
              We sent a code to <b>{sent?.email}</b>.
            </>
          }
          onBack={() => go('email')}
        >
          <form className="sync-form" onSubmit={submit(() => verify(code))} noValidate>
            <CodeInput
              length={sent?.code_length || 6}
              value={code}
              disabled={busy}
              onChange={(v) => {
                setCode(v)
                setError(null)
              }}
              onComplete={(v) => void verify(v)}
            />
            {problem}
            <Resend key={sent?.email} disabled={busy} onResend={send} />
          </form>
        </AuthCard>
      )

    case 'create':
      return (
        <AuthCard
          title="Create your account"
          sub={invite ? 'This server asks for an invite code.' : 'Almost there.'}
        >
          <form className="sync-form" onSubmit={submit(() => confirmed(create))} noValidate>
            {invite && (
              <Field label="Invite code" hint="From whoever runs the server.">
                <input
                  className="input"
                  value={inviteCode}
                  onChange={(e) => setInviteCode(e.target.value)}
                  autoComplete="off"
                  spellCheck={false}
                  autoFocus
                />
              </Field>
            )}
            {problem}
            <button
              className="btn primary"
              type="submit"
              disabled={busy || (invite && !inviteCode.trim())}
            >
              {busy ? 'Creating…' : 'Create account'}
            </button>
          </form>
        </AuthCard>
      )

    case 'unlock':
      return (
        <AuthCard
          title="Welcome back"
          sub={
            browser
              ? 'Your data is encrypted. Choose how to unlock it in this browser.'
              : 'Your data is encrypted. Choose how to unlock it on this computer.'
          }
        >
          <div className="sync-form">
            <div className="auth-options">
              <button type="button" disabled={busy} onClick={() => void ask()}>
                <Laptop size={20} aria-hidden="true" />
                <span>
                  <b>Approve on another computer</b>
                  <small>Type a short code there</small>
                </span>
                <ChevronRight size={16} aria-hidden="true" />
              </button>
              <button type="button" disabled={busy} onClick={() => go('key')}>
                <KeyRound size={20} aria-hidden="true" />
                <span>
                  <b>Use your recovery key</b>
                  <small>The one you saved when you made your account</small>
                </span>
                <ChevronRight size={16} aria-hidden="true" />
              </button>
            </div>
            {problem}
            {!browser && (
              <div className="auth-links">
                <button type="button" onClick={() => go('lost')}>
                  I have neither
                </button>
              </div>
            )}
          </div>
        </AuthCard>
      )

    case 'key':
      return (
        <AuthCard
          title="Enter your recovery key"
          sub="Upper or lower case, with or without dashes."
          onBack={() => go('unlock')}
        >
          <form className="sync-form" onSubmit={submit(unlock)} noValidate>
            <textarea
              className="input sync-mono auth-key"
              aria-label="Recovery key"
              rows={3}
              value={key}
              onChange={(e) => setKey(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== 'Enter') return
                e.preventDefault()
                if (key.trim()) void unlock()
              }}
              placeholder="XXXX-XXXX-XXXX-XXXX-…"
              spellCheck={false}
              autoComplete="off"
              autoFocus
            />
            {problem}
            <button className="btn primary" type="submit" disabled={busy || !key.trim()}>
              {busy ? 'Unlocking…' : 'Unlock'}
            </button>
          </form>
        </AuthCard>
      )

    case 'approve':
      return (
        <AuthCard title="Approve on another computer">
          <PairWait
            onEnd={(text) => {
              setStep('unlock')
              setError(text)
            }}
          />
        </AuthCard>
      )

    case 'lost':
      return (
        <AuthCard
          title="Start over"
          sub="Without another computer or the key, nobody can read your synced data."
          onBack={() => go('unlock')}
        >
          <StartOver
            server={server}
            email={sent?.email ?? email}
            busy={busy}
            run={confirmed}
            onDone={() => go(address ? 'email' : 'create')}
          />
          {problem}
        </AuthCard>
      )
  }
}

/** One field that looks like a box per digit, so pasting and autofill work as usual. */
function CodeInput({
  length,
  value,
  disabled,
  onChange,
  onComplete,
}: {
  length: number
  value: string
  disabled: boolean
  onChange: (value: string) => void
  onComplete: (value: string) => void
}) {
  return (
    <div className="auth-code">
      <input
        aria-label={`Code of ${length} digits`}
        inputMode="numeric"
        autoComplete="one-time-code"
        value={value}
        readOnly={disabled}
        autoFocus
        onChange={(e) => {
          const next = e.target.value.replace(/\D/g, '').slice(0, length)
          if (next === value) return
          onChange(next)
          if (next.length === length) onComplete(next)
        }}
        // The boxes show no caret of their own, so typing always goes on at the end.
        onSelect={(e) => {
          const end = e.currentTarget.value.length
          if (e.currentTarget.selectionStart !== end) e.currentTarget.setSelectionRange(end, end)
        }}
      />
      {Array.from({ length }, (_, i) => (
        <span
          key={i}
          aria-hidden="true"
          className={i === Math.min(value.length, length - 1) ? 'next' : undefined}
        >
          {value[i]}
        </span>
      ))}
    </div>
  )
}

function Resend({ disabled, onResend }: { disabled: boolean; onResend: () => Promise<void> }) {
  const [left, setLeft] = useState(RESEND)
  useEffect(() => {
    if (left <= 0) return
    const t = setTimeout(() => setLeft(left - 1), 1000)
    return () => clearTimeout(t)
  }, [left])
  return (
    <p className="auth-switch">
      No mail? Look in your spam folder
      {left > 0 ? (
        `, or ask again in ${left} s.`
      ) : (
        <>
          , or{' '}
          <button
            type="button"
            disabled={disabled}
            onClick={() => void onResend().then(() => setLeft(RESEND))}
          >
            send a new code
          </button>
          .
        </>
      )}
    </p>
  )
}

/** The last resort: clears the encrypted data on the server after a waiting time. */
function StartOver({
  server,
  email,
  busy,
  run,
  onDone,
}: {
  server: string
  email: string
  busy: boolean
  run: (action: () => Promise<void>) => Promise<void>
  onDone: () => void
}) {
  const [note, setNote] = useState<StartOverNote | null>(() => {
    const n = loadStartOver()
    return n && n.user === email && n.server === server ? n : null
  })
  const request = (): void =>
    void run(async () => {
      const { wait_ms } = await getClient().syncStartOver({ server: '', user: '' })
      const next = { server, user: email, after: Date.now() + wait_ms }
      saveStartOver(next)
      setNote(next)
    })
  const finish = (): void =>
    void run(async () => {
      await getClient().syncConfirmStartOver({ server: '', user: '' })
      saveStartOver(null)
      onDone()
    })
  const waiting = !!note && note.after > Date.now()
  return (
    <div className="sync-form">
      <p className="sync-step">
        {!note &&
          'You can clear it from the server and begin again. There is a waiting time of up to 30 days, and signing in on any computer cancels it. Your networks and messages are not touched.'}
        {waiting && (
          <>
            Requested. Come back after <b>{new Date(note.after).toLocaleString()}</b> to finish.
            Signing in on any computer cancels it.
          </>
        )}
        {note && !waiting && 'The waiting time is over. This clears your synced data for good.'}
      </p>
      {!waiting && (
        <button
          className="btn danger"
          type="button"
          disabled={busy}
          onClick={note ? finish : request}
        >
          {note ? 'Clear and start over' : 'Request to start over'}
        </button>
      )}
    </div>
  )
}
