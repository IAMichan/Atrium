import { useEffect, useState } from 'react'
import { isInstalled } from './installed'
import { hasNotice } from './session'

/** The address of the page to sign in, so that Back leads to the page about Atrium again. */
export const SIGN_IN = '#sign-in'

/**
 * Whether somebody without a sign-in gets the page to sign in right away. An address with more in it
 * was meant for the app, the icon on a home screen belongs to somebody who uses it already, and a
 * notice says why they were signed out.
 */
export const wantsSignIn = (hash = location.hash): boolean =>
  hash.length > 1 || isInstalled() || hasNotice()

/** Which of the two is open, together with the history of the tab. */
export function useDoor(): { signingIn: boolean; go: (signIn: boolean) => void } {
  const [signingIn, setSigningIn] = useState(wantsSignIn)
  useEffect(() => {
    const follow = (): void => setSigningIn(wantsSignIn())
    window.addEventListener('popstate', follow)
    return () => window.removeEventListener('popstate', follow)
  }, [])
  const go = (signIn: boolean): void => {
    history.pushState(null, '', signIn ? SIGN_IN : location.pathname)
    setSigningIn(signIn)
  }
  return { signingIn, go }
}

/** Once somebody is in, the address is that of the app. */
export function leaveDoor(): void {
  if (location.hash === SIGN_IN) history.replaceState(history.state, '', location.pathname)
}
