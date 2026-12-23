import type { WebContents } from 'electron'
import { wait } from './mailWebPage'
import { FIELD_SCRIPT, SUBMIT_SCRIPT, sameSite, type Secrets } from './util/passwordFill'

/** The world of the script in the page: it sees the page, the page does not see it. */
const SIGN_IN_WORLD = 1002
const STEP_MS = 400
const STEP_TIMEOUT = 8000
const MAX_STEPS = 4

type Kind = 'name' | 'password' | 'code'

async function probe(contents: WebContents): Promise<Kind | null> {
  if (contents.isDestroyed()) return null
  try {
    const kind: unknown = await contents.executeJavaScriptInIsolatedWorld(
      SIGN_IN_WORLD,
      [{ code: FIELD_SCRIPT }],
      false,
    )
    return kind === 'name' || kind === 'password' || kind === 'code' ? kind : null
  } catch {
    return null
  }
}

/** Goes on: the button of the page, and only when it has none the Enter key. */
async function submit(contents: WebContents): Promise<void> {
  try {
    const pressed: unknown = await contents.executeJavaScriptInIsolatedWorld(
      SIGN_IN_WORLD,
      [{ code: SUBMIT_SCRIPT }],
      false,
    )
    if (pressed === true) return
  } catch {
    // The key does it too.
  }
  press(contents)
}

function press(contents: WebContents): void {
  contents.sendInputEvent({ type: 'keyDown', keyCode: 'Enter' })
  contents.sendInputEvent({ type: 'char', keyCode: '\r' })
  contents.sendInputEvent({ type: 'keyUp', keyCode: 'Enter' })
}

export type SignInResult = 'done' | 'partly' | 'stuck'

/**
 * Types the login into the page, step by step as the page asks: the address, then the password,
 * then a code. The secret goes to the field that has the cursor, and into no script. Each step
 * checks again that the page is still one that this login belongs to.
 *
 * `finished` says that the mailbox itself is open.
 */
export async function signIn(
  contents: WebContents,
  secrets: Secrets,
  finished: () => boolean,
): Promise<SignInResult> {
  let kind = await probe(contents)
  let steps = 0
  while (kind && steps < MAX_STEPS) {
    if (!secrets.urls.some((u) => sameSite(contents.getURL(), u))) return 'partly'
    const value =
      kind === 'name' ? secrets.username : kind === 'password' ? secrets.password : secrets.code
    if (!value) return 'partly'
    contents.focus()
    contents.insertText(value)
    await wait(150)
    await submit(contents)
    steps += 1
    // Wait for the page to ask something else, or to open the mailbox.
    const until = Date.now() + STEP_TIMEOUT
    let next: Kind | null = kind
    while (Date.now() < until) {
      await wait(STEP_MS)
      if (finished()) return 'done'
      next = await probe(contents)
      if (next && next !== kind) break
    }
    if (next === kind) return 'stuck' // the same question again: it did not like the answer
    kind = next
  }
  await wait(STEP_MS)
  return finished() ? 'done' : 'partly'
}
