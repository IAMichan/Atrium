import { KeyRound } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { Mailbox } from '@/api/mail'
import type { SignInOption } from '../../../../shared/ipc'
import { Popover } from '@/components/Popover'
import { bridgeError } from '@/lib/ai'
import { displayName } from '@/lib/files'
import { td } from '@/lib/i18n'
import { useStore } from '@/store'

type View =
  | { type: 'busy'; text: string }
  | { type: 'pick'; options: SignInOption[] }
  | { type: 'error'; text: string }

/** Signs in on the page of a web mailbox with a login of 1Password. */
export function SignInMenu({ box }: { box: Mailbox }) {
  if (!window.atrium?.mailWebLogins) return null
  return (
    <Popover
      label="Sign in with 1Password"
      align="end"
      trigger={(p) => (
        <button
          className="icon-btn"
          aria-label="Sign in with 1Password"
          title="Sign in with 1Password"
          {...p}
        >
          <KeyRound size={16} />
        </button>
      )}
    >
      {(close) => <Logins box={box} close={close} />}
    </Popover>
  )
}

function Logins({ box, close }: { box: Mailbox; close: () => void }) {
  const [view, setView] = useState<View>({ type: 'busy', text: 'Looking in 1Password…' })
  const started = useRef(false)

  const signIn = async (ref: string): Promise<void> => {
    setView({ type: 'busy', text: 'Signing in…' })
    try {
      const result = await window.atrium!.mailWebSignIn(box.id, ref)
      close()
      const { showToast } = useStore.getState()
      if (result === 'done') showToast('Signed in')
      else if (result === 'partly') showToast('Go on in the page')
      else showToast('The page did not accept it', { tone: 'error' })
    } catch (e) {
      setView({ type: 'error', text: bridgeError(e, 'That did not work. Try again.') })
    }
  }

  useEffect(() => {
    if (started.current) return
    started.current = true
    window
      .atrium!.mailWebLogins(box.id, box.email)
      .then((found) => {
        if (found.auto) void signIn(found.auto)
        else if (found.options.length === 0)
          setView({ type: 'error', text: 'There is no login for this page in 1Password.' })
        else setView({ type: 'pick', options: found.options })
      })
      .catch((e: unknown) =>
        setView({ type: 'error', text: bridgeError(e, 'That did not work. Try again.') }),
      )
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  if (view.type === 'pick') {
    return (
      <div role="menu" aria-label="Logins in 1Password" className="signin-menu">
        {view.options.map((o) => (
          <button
            key={o.ref}
            role="menuitem"
            className="menu-item"
            onClick={() => void signIn(o.ref)}
          >
            <KeyRound size={15} aria-hidden="true" />
            <span className="truncate">
              <bdi>{displayName(o.title)}</bdi>
              {o.username && <small> {displayName(o.username)}</small>}
            </span>
          </button>
        ))}
      </div>
    )
  }
  return (
    <p className="signin-note" role="status">
      {view.type === 'busy' && <span className="spinner" aria-hidden="true" />}
      {td(view.text)}
    </p>
  )
}
