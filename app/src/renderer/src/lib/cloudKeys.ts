import type { SecretName } from '@shared/ipc'
import { create } from 'zustand'
import { ApiError, type AtriumClient } from '@/api/client'
import { getClient } from '@/api/session'
import type { CloudKeys } from '@/api/types'
import { useStore } from '@/store'
import { isWebVersion } from './web'

/**
 * The keys for GIFs and the AI service. When the chats come from an always-on Atrium, such as the
 * one in the cloud, it keeps them, so they work on every device, and it does what needs them. No
 * device gets a key back. Without one they stay on the computer (main/secrets.ts).
 */
interface State {
  where:
    | 'looking'
    /** The chats come from a computer: keys stay on it. */
    | 'computer'
    | 'cloud'
    /** The cloud has an Atrium from before it kept keys. */
    | 'old'
    /** The cloud does not answer now. */
    | 'away'
  /** What the cloud has, as far as known. */
  keys: CloudKeys | null
}

export const useCloudKeys = create<State>(() => ({ where: 'looking', keys: null }))

const KEEP_MS = 4000
let asked: { at: number; client: AtriumClient; answer: Promise<State> } | null = null

async function ask(client: AtriumClient): Promise<State> {
  try {
    const health = useStore.getState().health ?? (await client.health())
    if (!health.always_on) return { where: 'computer', keys: null }
    return { where: 'cloud', keys: await client.keys() }
  } catch (e) {
    if (e instanceof ApiError && (e.status === 403 || e.status === 404))
      return { where: 'old', keys: null }
    return { where: 'away', keys: useCloudKeys.getState().keys }
  }
}

function keep(next: State): State {
  const now = useCloudKeys.getState()
  // The same answer stays the same object, so nothing asks again because of it.
  if (JSON.stringify(now) === JSON.stringify(next)) return now
  useCloudKeys.setState(next)
  return next
}

/** Looks what the cloud has. An answer of a moment ago is good enough, unless `fresh`. */
export function lookInCloud(fresh = false): Promise<State> {
  let client: AtriumClient
  try {
    client = getClient()
  } catch {
    return Promise.resolve(useCloudKeys.getState())
  }
  if (fresh || !asked || asked.client !== client || Date.now() - asked.at > KEEP_MS) {
    const mine = { at: Date.now(), client, answer: ask(client) }
    // An older answer must not overwrite a newer one.
    mine.answer = mine.answer.then((s) => (asked === mine ? keep(s) : s))
    asked = mine
  }
  return asked.answer
}

/** A model on the computer itself, or in its network: the cloud cannot reach that. */
export const isOwnService = (url: string): boolean => !isWebVersion && /^http:/i.test(url)

/** Whether the cloud does what needs this key. */
export async function inCloud(name: SecretName): Promise<boolean> {
  if (name === 'ai' && isOwnService(useStore.getState().prefs.aiUrl)) return false
  return (await lookInCloud()).keys?.[name] ?? false
}

/** Saves a key in the cloud; an empty value removes it. Without a value only the address changes. */
export async function saveInCloud(
  name: SecretName,
  change: { value?: string; url?: string },
): Promise<void> {
  const client = getClient()
  const keys = await client.setKey(name, change)
  asked = { at: Date.now(), client, answer: Promise.resolve(keep({ where: 'cloud', keys })) }
}

/** Moves the key of this computer to the cloud. The page never sees it. */
export async function moveToCloud(name: SecretName, url?: string): Promise<void> {
  await window.atrium?.shareSecret(name, url)
  await lookInCloud(true)
}
