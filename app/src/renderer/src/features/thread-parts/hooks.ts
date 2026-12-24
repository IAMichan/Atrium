import { useEffect, useState } from 'react'
import { getClient } from '@/api/session'
import type { CloudKeys, Person } from '@/api/types'
import type { SecretName } from '@shared/ipc'
import { useCloudKeys } from '@/lib/cloudKeys'
import { hasSecret as askSecret } from '@/lib/helper'
import { useHome } from '@/lib/home'
import { isWebVersion } from '@/lib/web'

const SECRET_TTL_MS = 4000
const secrets = new Map<
  SecretName,
  { at: number; cloud: CloudKeys | null; value: Promise<boolean> }
>()

function hasSecret(name: SecretName): Promise<boolean> {
  if (isWebVersion) return askSecret(name).catch(() => false) // it remembers the answer itself
  const cached = secrets.get(name)
  const cloud = useCloudKeys.getState().keys
  if (cached && cached.cloud === cloud && Date.now() - cached.at < SECRET_TTL_MS)
    return cached.value
  const value = askSecret(name).catch(() => false)
  secrets.set(name, { at: Date.now(), cloud, value })
  return value
}

/** True once a key is stored for the AI service ("ai") or the GIF service ("giphy"). */
export const useSecret = (name: SecretName, enabled = true): boolean =>
  useSecretAnswer(name, enabled) ?? false

/** The same, and null until it is known. */
export function useSecretAnswer(name: SecretName, enabled = true): boolean | null {
  const [set, setSet] = useState<boolean | null>(null)
  const home = useHome((s) => s.window)
  const cloud = useCloudKeys((s) => s.keys)
  useEffect(() => {
    if (!enabled) return
    let alive = true
    void hasSecret(name).then((value) => alive && setSet(value))
    return () => {
      alive = false
    }
  }, [name, enabled, home, cloud])
  return enabled ? set : false
}

const memberCache = new Map<string, Promise<Person[]>>()

/** Members of a group chat, for mentions. Loaded once per chat. */
export function useMembers(chatId: string, enabled: boolean): Person[] {
  const [members, setMembers] = useState<{ chatId: string; people: Person[] } | null>(null)
  useEffect(() => {
    if (!enabled) return
    let alive = true
    let request = memberCache.get(chatId)
    if (!request) {
      request = getClient().members(chatId)
      memberCache.set(chatId, request)
      request.catch(() => memberCache.delete(chatId))
    }
    request.then(
      (people) => alive && setMembers({ chatId, people }),
      () => undefined,
    )
    return () => {
      alive = false
    }
  }, [chatId, enabled])
  return members?.chatId === chatId ? members.people : []
}
