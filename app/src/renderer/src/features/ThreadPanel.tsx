import { SendHorizontal } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { getClient } from '@/api/session'
import type { Message } from '@/api/types'
import { isComposing } from '@/lib/keys'
import { useStore } from '@/store'
import { MessageRow } from './MessageRow'
import { PanelShell } from './SidePanel'

const GROUP_GAP_MS = 5 * 60_000

/** The first message of a thread, its answers and a box that answers inside the thread. */
export function ThreadPanel({ root }: { root: Message }) {
  const rootId = root.thread_root ?? root.id
  const chatId = root.chat_id
  const live = useStore((s) => s.messages[chatId])
  const group = useStore((s) => s.chats[chatId]?.kind !== 'dm')
  const canReply = useStore((s) => s.chats[chatId]?.capabilities.threads ?? false)
  const [fetched, setFetched] = useState<Message[]>([])
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [text, setText] = useState('')
  const input = useRef<HTMLTextAreaElement>(null)
  const scroller = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let current = true
    setStatus('loading')
    getClient()
      .thread(rootId)
      .then(
        (list) => {
          if (!current) return
          setFetched(list)
          setStatus('ready')
        },
        () => current && setStatus('error'),
      )
    return () => {
      current = false
    }
  }, [rootId])

  // What is already on screen wins over the copy from the server: it is newer.
  const thread = useMemo(() => {
    const byId = new Map<string, Message>()
    for (const m of fetched) byId.set(m.id, m)
    for (const m of live ?? []) {
      if (m.id === rootId || m.thread_root === rootId) byId.set(m.id, m)
    }
    if (!byId.has(rootId)) byId.set(rootId, root)
    return [...byId.values()].sort((a, b) => a.timestamp - b.timestamp || a.id.localeCompare(b.id))
  }, [fetched, live, root, rootId])

  const head = thread.find((m) => m.id === rootId) ?? root
  const answers = thread.filter((m) => m.id !== rootId)

  useEffect(() => {
    const el = scroller.current
    if (el) el.scrollTop = el.scrollHeight
  }, [answers.length])
  useEffect(() => input.current?.focus({ preventScroll: true }), [rootId])

  const send = (event?: FormEvent): void => {
    event?.preventDefault()
    const value = text.trim()
    if (!value) return
    setText('')
    void useStore.getState().sendText(chatId, value, { thread_root: rootId })
  }
  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key !== 'Enter' || event.shiftKey || isComposing(event.nativeEvent)) return
    const { enterSends } = useStore.getState().prefs
    if (enterSends === 'mod' && !event.ctrlKey && !event.metaKey) return
    event.preventDefault()
    send()
  }

  const grouped = (list: Message[], index: number) => {
    const m = list[index] as Message
    const before = list[index - 1]
    const after = list[index + 1]
    const same = (a: Message, b: Message): boolean =>
      a.sender.id === b.sender.id && Math.abs(b.timestamp - a.timestamp) < GROUP_GAP_MS
    return {
      firstInGroup: !before || !same(before, m),
      lastInGroup: !after || !same(m, after),
    }
  }

  const replies = answers.length
  return (
    <PanelShell
      title="Thread"
      subtitle={
        replies === 0 ? 'No replies yet' : `${replies} ${replies === 1 ? 'reply' : 'replies'}`
      }
    >
      <div className="side-body scroll side-thread" ref={scroller}>
        <MessageRow
          message={head}
          firstInGroup
          lastInGroup
          showSender={group && !head.sender.is_me}
          reserveAvatar={group}
          highlighted={false}
          context="panel"
        />
        {status === 'loading' && answers.length === 0 && (
          <p className="side-note" role="status">
            Loading replies…
          </p>
        )}
        {status === 'error' && (
          <p className="side-note" role="alert">
            Could not load the replies. Close the thread and open it again.
          </p>
        )}
        {replies > 0 && (
          <div className="thread-divider">
            <span>
              {replies} {replies === 1 ? 'reply' : 'replies'}
            </span>
          </div>
        )}
        {answers.map((m, i) => {
          const g = grouped(answers, i)
          return (
            <MessageRow
              key={m.client_txn_id ?? m.id}
              message={m}
              firstInGroup={g.firstInGroup}
              lastInGroup={g.lastInGroup}
              showSender={group && g.firstInGroup && !m.sender.is_me}
              reserveAvatar={group}
              highlighted={false}
              context="panel"
            />
          )
        })}
      </div>
      {canReply && (
        <form className="side-reply" onSubmit={send}>
          <textarea
            ref={input}
            rows={1}
            value={text}
            placeholder="Reply in thread"
            aria-label="Reply in thread"
            onChange={(e) => setText(e.target.value)}
            onKeyDown={onKeyDown}
          />
          <button
            className="btn primary icon-send"
            type="submit"
            aria-label="Send reply"
            disabled={!text.trim()}
          >
            <SendHorizontal size={16} />
          </button>
        </form>
      )}
    </PanelShell>
  )
}
