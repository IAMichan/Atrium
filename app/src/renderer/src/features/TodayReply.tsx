import { Tick } from '@/components/Tick'
import { SendHorizontal } from 'lucide-react'
import { useEffect, useRef, type KeyboardEvent } from 'react'
import { displayName } from '@/lib/files'
import { isComposing } from '@/lib/keys'
import type { Conversation } from '@/lib/merge'
import { useStore } from '@/store'

/** Where an answer goes: the chat of the last message, when people can write there. */
export function replyChat(c: Conversation): string | null {
  const chat = c.chats[0]
  return chat && !chat.read_only && !chat.blocked && !chat.request ? chat.id : null
}

/** A short answer without leaving the page. What is typed is the draft of that chat. */
export function QuickReply({ c, onClose }: { c: Conversation; onClose: () => void }) {
  const text = useStore((s) => s.drafts[c.key]?.text ?? '')
  const field = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    const el = field.current
    el?.focus()
    el?.setSelectionRange(el.value.length, el.value.length)
  }, [])
  const send = (): void => {
    const chatId = replyChat(c)
    if (!chatId || !text.trim()) return
    void sendFromHere(c, chatId, text)
    onClose()
  }
  const onKeyDown = (e: KeyboardEvent): void => {
    if (isComposing(e.nativeEvent)) return
    if (e.key === 'Escape') {
      e.stopPropagation()
      onClose()
    } else if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      send()
    }
  }
  const name = displayName(c.title)
  return (
    <li className="today-reply">
      <textarea
        ref={field}
        rows={1}
        value={text}
        dir="auto"
        placeholder={`Answer ${name}`}
        aria-label={`Answer ${name}`}
        onChange={(e) => useStore.getState().setDraft(c.key, e.target.value)}
        onKeyDown={onKeyDown}
      />
      <button
        type="button"
        className="icon-btn"
        aria-label="Send"
        title="Send"
        disabled={!text.trim()}
        onClick={send}
      >
        <SendHorizontal size={18} aria-hidden="true" />
        <Tick />
      </button>
    </li>
  )
}

async function sendFromHere(c: Conversation, chatId: string, text: string): Promise<void> {
  const { sendText, setDraft, showToast, markConversationRead, openConversation } =
    useStore.getState()
  setDraft(c.key, '')
  markConversationRead(c.key)
  const sending = sendText(chatId, text)
  // It is in the chat at once, also while it can still be taken back.
  const txn = useStore.getState().messages[chatId]?.findLast((m) => m.sender.is_me)?.client_txn_id
  const name = displayName(c.title)
  if (txn && useStore.getState().held[txn] !== undefined)
    showToast(`To ${name}: ${text.trim()}`, { undo: () => useStore.getState().undoSend(txn) })
  await sending
  const sent = useStore.getState().messages[chatId]?.find((m) => m.client_txn_id === txn)
  if (txn && sent?.status === 'failed')
    showToast(`Your answer to ${name} was not sent`, {
      tone: 'error',
      action: { label: 'Open', run: () => openConversation(c.key) },
    })
}
