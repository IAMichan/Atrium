import { useEffect } from 'react'
import { create } from 'zustand'
import { getClient } from '@/api/session'
import type { Chat, Coder, CoderAction, CoderChoices } from '@/api/types'
import { useStore } from '@/store'

export const T3CODE = 't3code'

interface Coders {
  /** How the agent of a chat is doing, for the chats that were opened. */
  byChat: Record<string, Coder>
  /** What an agent can be set to, per account. */
  choices: Record<string, CoderChoices>
}

export const useCoders = create<Coders>(() => ({ byChat: {}, choices: {} }))

/** The newest question per chat: an answer that was overtaken must not come back. */
const asked = new Map<string, number>()

const keep = (chatId: string, coder: Coder): void =>
  useCoders.setState((s) => ({ byChat: { ...s.byChat, [chatId]: coder } }))

async function newest(chatId: string, ask: () => Promise<Coder>): Promise<void> {
  const turn = (asked.get(chatId) ?? 0) + 1
  asked.set(chatId, turn)
  const coder = await ask()
  if (asked.get(chatId) === turn) keep(chatId, coder)
}

const load = (chatId: string): Promise<void> => newest(chatId, () => getClient().coder(chatId))

const FIRST_RETRY_MS = 2000
const LAST_RETRY_MS = 60_000

/** The core says that something changed. Only a chat that was looked at asks what. */
export function coderChanged(chatId: string): void {
  if (useCoders.getState().byChat[chatId]) void load(chatId).catch(() => undefined)
}

export const act = (chatId: string, action: CoderAction): Promise<void> =>
  newest(chatId, () => getClient().actCoder(chatId, action))

/** The agent of a chat, or undefined for an ordinary chat and until it is known. */
export function useCoder(chat: Chat | undefined): Coder | undefined {
  const id = chat?.network === T3CODE ? chat.id : undefined
  // After a lost connection what happened meanwhile did not come in.
  const live = useStore((s) => s.streamOpen)
  const state = useStore((s) => s.accounts[chat?.account_id ?? '']?.state)
  useEffect(() => {
    if (!id) return
    let timer = 0
    let wait = FIRST_RETRY_MS
    let open = true
    // Just after the start the account is still connecting. What was known stays meanwhile; the bar
    // above the messages says when it is not connected.
    const again = (): void => {
      load(id).catch(() => {
        if (!open) return
        timer = window.setTimeout(again, wait)
        wait = Math.min(wait * 2, LAST_RETRY_MS)
      })
    }
    again()
    return () => {
      open = false
      window.clearTimeout(timer)
    }
  }, [id, live, state])
  return useCoders((s) => (id ? s.byChat[id] : undefined))
}

export async function loadChoices(accountId: string): Promise<CoderChoices> {
  const choices = await getClient().coderChoices(accountId)
  useCoders.setState((s) => ({ choices: { ...s.choices, [accountId]: choices } }))
  return choices
}
