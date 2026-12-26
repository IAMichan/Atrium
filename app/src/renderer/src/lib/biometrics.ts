import { isWebVersion } from './web'

/**
 * Face ID, a fingerprint or Windows Hello, instead of typing the passcode. The device does the
 * looking and only says yes or no; Atrium never gets a face or a finger. In the browser this goes
 * through WebAuthn, on a Mac through the system.
 */
const TOUCH_ID = 'touchid'
const TIMEOUT_MS = 60_000
/** The bit in the answer that says the device checked the person, and not only that one was there. */
const VERIFIED = 0x04

/** What the device calls it. */
export function biometricsName(agent = navigator.userAgent, touches = navigator.maxTouchPoints) {
  // An iPad says that it is a Mac.
  if (/iPhone|iPad/.test(agent) || (/Macintosh/.test(agent) && touches > 1))
    return 'Face ID or Touch ID'
  if (/Macintosh/.test(agent)) return 'Touch ID'
  if (/Windows/.test(agent)) return 'Windows Hello'
  return 'your face or fingerprint'
}

export async function hasBiometrics(): Promise<boolean> {
  try {
    if (!isWebVersion) return (await window.atrium?.canTouchId?.()) ?? false
    return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()
  } catch {
    return false
  }
}

const random = (length: number): Uint8Array<ArrayBuffer> =>
  crypto.getRandomValues(new Uint8Array(length))
const toText = (bytes: ArrayBuffer): string => btoa(String.fromCharCode(...new Uint8Array(bytes)))
const toBytes = (text: string): Uint8Array<ArrayBuffer> =>
  Uint8Array.from(atob(text), (c) => c.charCodeAt(0))

/** Asks the person once, and returns what verifyBiometrics needs later. Null when they said no. */
export async function enrollBiometrics(): Promise<string | null> {
  if (!isWebVersion) return (await window.atrium?.askTouchId?.()) ? TOUCH_ID : null
  try {
    const made = await navigator.credentials.create({
      publicKey: {
        challenge: random(32),
        rp: { name: 'Atrium' },
        // Not the name of the one that signs in (web/passkey.ts): a phone shows both in one list.
        user: { id: random(16), name: 'Atrium lock', displayName: 'Atrium lock' },
        pubKeyCredParams: [
          { type: 'public-key', alg: -7 },
          { type: 'public-key', alg: -257 },
        ],
        authenticatorSelection: {
          authenticatorAttachment: 'platform',
          residentKey: 'discouraged',
          userVerification: 'required',
        },
        timeout: TIMEOUT_MS,
      },
    })
    return made ? toText((made as PublicKeyCredential).rawId) : null
  } catch {
    return null
  }
}

/** Whether the device knows the person who is there. */
export async function verifyBiometrics(id: string): Promise<boolean> {
  try {
    if (!isWebVersion) return id === TOUCH_ID && ((await window.atrium?.askTouchId?.()) ?? false)
    const found = await navigator.credentials.get({
      publicKey: {
        challenge: random(32),
        allowCredentials: [{ type: 'public-key', id: toBytes(id), transports: ['internal'] }],
        userVerification: 'required',
        timeout: TIMEOUT_MS,
      },
    })
    if (!found) return false
    const { authenticatorData } = (found as PublicKeyCredential)
      .response as AuthenticatorAssertionResponse
    return ((new Uint8Array(authenticatorData)[32] ?? 0) & VERIFIED) !== 0
  } catch {
    return false
  }
}
