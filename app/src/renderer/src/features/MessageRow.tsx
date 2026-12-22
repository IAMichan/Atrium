import { useT3 } from '@/lib/t3'
import { quickT3 } from './t3Actions'
import { Ban, MessagesSquare, MoreHorizontal, Reply, SmilePlus, SquareTerminal } from 'lucide-react'
import { displayName } from '@/lib/files'
import {
  memo,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
} from 'react'
import type { Message, Receipt } from '@/api/types'
import { Avatar } from '@/components/Avatar'
import { translate } from '@/lib/ai'
import { avatarColor } from '@/lib/colors'
import { isBigEmoji } from '@/lib/emoji'
import { codeIn } from '@/lib/facts'
import { plainText, richText } from '@/lib/richtext'
import { formatClock, formatSpan } from '@/lib/time'
import { useStore } from '@/store'
import { Foldable } from './thread-parts/Foldable'
import { Album, AttachmentList, LinkCard, LocationCard } from './thread-parts/Attachments'
import { ContactCards, ForwardedLabel } from './thread-parts/Contacts'
import { fullDate } from './thread-parts/format'
import { CodeButton, factsOf } from './thread-parts/Facts'
import { isSettled, MessageMenu, type MenuMode, type MenuState } from './thread-parts/MessageMenu'
import { PollView } from './thread-parts/PollView'
import { ReactionList } from './thread-parts/ReactionList'
import { FailedLine, MetaLine } from './thread-parts/Status'
import { isViewOnce, ViewOnceCard } from './thread-parts/ViewOnce'

export interface MessageRowProps {
  /** Photos that were sent one after the other, this message first: they show as one. */
  album?: Message[]
  message: Message
  firstInGroup?: boolean
  lastInGroup?: boolean
  /** The time stands under this message; false shows it on hover only. */
  timeBelow?: boolean
  /** Show the sender's name above the first message of a group chat. */
  showSender?: boolean
  /** Leave room for the sender's photo (group chats). */
  reserveAvatar?: boolean
  highlighted?: boolean
  /**
   * "timeline" is the main conversation. "panel" is for the thread and find panels: no thread
   * link and no "reply in thread", and `onReply` can take over the reply button.
   */
  context?: 'timeline' | 'panel'
  /** Show delivery state (sent, delivered, read) in the line under the message. */
  showStatus?: boolean
  /** When the other person read it, for the message that shows its state. */
  readAt?: number
  /** Group chats: who has read up to this message. */
  seenBy?: Receipt[]
  onReply?: (message: Message) => void
}

type Translation = { state: 'busy' | 'done' | 'error'; text: string }

export const MessageRow = memo(function MessageRow(props: MessageRowProps) {
  const {
    message: m,
    album,
    firstInGroup = true,
    lastInGroup = true,
    timeBelow = true,
    showSender = false,
    reserveAvatar = false,
    highlighted = false,
    context = 'timeline',
    showStatus = false,
    readAt,
    seenBy,
    onReply,
  } = props
  const me = m.sender.is_me
  // Memoised rows redraw when the 12/24-hour setting changes, so their times follow it.
  useStore((s) => s.prefs.clock)
  const inOpenThread = useStore((s) => s.side?.type === 'thread' && s.side.root.id === m.id)
  const settled = isSettled(m)
  const t3 = useT3()
  const row = useRef<HTMLDivElement>(null)
  const bubble = useRef<HTMLDivElement>(null)
  const [menu, setMenu] = useState<MenuState | null>(null)
  const [translation, setTranslation] = useState<Translation | null>(null)

  const hasPoll = !!m.poll
  const hideText =
    hasPoll ||
    isViewOnce(m) ||
    !!m.contacts?.length ||
    (!!m.location && (m.text === '' || m.text === m.location.name || /^https?:\/\//.test(m.text)))
  const showBubble = m.deleted || (m.text !== '' && !hideText)
  const big =
    !m.deleted && !m.reply_to && m.attachments.length === 0 && !m.location && isBigEmoji(m.text)
  const content = useMemo(() => {
    const words = factsOf(m.text, m.timestamp, m.sender.name)
    return m.html ? richText(displayName(m.html), words) : plainText(displayName(m.text), words)
  }, [m.html, m.text, m.timestamp, m.sender.name])
  const code = useMemo(() => (me || m.deleted ? null : codeIn(m.text)), [me, m.deleted, m.text])

  const selecting = useStore((s) => context === 'timeline' && s.selection !== null)
  const chosen = useStore((s) => context === 'timeline' && !!s.selection?.includes(m.id))
  const choosable = !m.deleted && settled && !isViewOnce(m)
  const choose = (): void => {
    if (!choosable) return
    const ids = (album ?? [m]).map((x) => x.id)
    const now = useStore.getState().selection ?? []
    useStore
      .getState()
      .setSelection(chosen ? now.filter((id) => !ids.includes(id)) : [...now, ...ids])
  }
  // While selecting, a click anywhere in the row ticks it and does nothing else.
  const onClickCapture = (event: ReactMouseEvent): void => {
    if (!selecting || !row.current?.contains(event.target as Node)) return
    event.preventDefault()
    event.stopPropagation()
    choose()
  }
  /** Twice in the empty space beside a message answers it; on the text it selects a word. */
  const onDoubleClick = (event: ReactMouseEvent): void => {
    const el = event.target as HTMLElement
    if (selecting || !choosable || !row.current?.contains(el)) return
    if (!el.matches('.msg, .msg-body, .msg-line, .msg-content, .msg-meta')) return
    if (!useStore.getState().chats[m.chat_id]?.capabilities.reply) return
    window.getSelection()?.removeAllRanges()
    if (onReply) onReply(m)
    else useStore.getState().setReplyTo(m)
  }

  const selectionText = (): string => {
    const sel = window.getSelection()
    if (!sel || sel.isCollapsed || !row.current?.contains(sel.anchorNode)) return ''
    return sel.toString().trim()
  }
  const openMenu = (
    anchor: MenuState['anchor'],
    mode: MenuMode = 'menu',
    attachmentId?: string,
  ): void => setMenu({ anchor, mode, selection: selectionText(), attachmentId })
  /** The photo of an album that a click is about; the row itself for the rest. */
  const [about, setAbout] = useState(m.id)
  const target = album?.find((x) => x.id === about) ?? m

  const onContextMenu = (event: ReactMouseEvent): void => {
    const target = event.target as HTMLElement
    // Events of the floating menu bubble through React, but it is not part of the row.
    if (!row.current?.contains(target) || target.closest('a, input, audio, video')) return
    if (m.deleted && m.status !== 'failed') return
    event.preventDefault()
    setAbout((target.closest('[data-of]') as HTMLElement | null)?.dataset.of ?? m.id)
    const attachment = target.closest<HTMLElement>('[data-attachment]')?.dataset.attachment
    openMenu({ x: event.clientX, y: event.clientY }, 'menu', attachment)
  }

  // The middle mouse button hands the message to T3 Code. On a link it keeps its own meaning.
  const middle = (event: ReactMouseEvent): boolean =>
    event.button === 1 &&
    t3 &&
    !m.deleted &&
    settled &&
    !isViewOnce(m) &&
    !!row.current?.contains(event.target as Node) &&
    !(event.target as HTMLElement).closest('a')
  const onMouseDown = (event: ReactMouseEvent): void => {
    if (middle(event)) event.preventDefault() // no scrolling with the mouse
  }
  const onAuxClick = (event: ReactMouseEvent): void => {
    if (!middle(event)) return
    event.preventDefault()
    void quickT3(m, selectionText())
  }

  const onKeyDown = (event: ReactKeyboardEvent): void => {
    if (event.target !== event.currentTarget) return
    if (
      event.key === 'Enter' ||
      event.key === 'ContextMenu' ||
      (event.key === 'F10' && event.shiftKey)
    ) {
      event.preventDefault()
      const box = (bubble.current ?? row.current)?.getBoundingClientRect()
      if (box) openMenu({ x: box.left + 12, y: box.bottom - 4 })
    }
  }

  const startTranslation = (): void => {
    setTranslation({ state: 'busy', text: '' })
    translate(m.text).then(
      (text) => setTranslation({ state: 'done', text: text.trim() }),
      (error: unknown) =>
        setTranslation({
          state: 'error',
          text: error instanceof Error ? error.message : 'Could not translate this message.',
        }),
    )
  }

  const classes = [
    'msg',
    me ? 'me' : 'them',
    firstInGroup && 'first',
    lastInGroup && 'last',
    highlighted && 'highlighted',
    m.status === 'pending' && 'pending',
    menu && 'menu-open',
    selecting && 'selecting',
    chosen && 'chosen',
  ]
  const who = me ? 'You' : m.sender.name
  const timeUnder = lastInGroup && timeBelow
  const showMeta = timeUnder || !!m.bookmarked_at || (seenBy?.length ?? 0) > 0 || showStatus

  return (
    <div
      ref={row}
      className={classes.filter(Boolean).join(' ')}
      role="group"
      aria-label={`${who}, ${formatClock(m.timestamp)}`}
      tabIndex={-1}
      data-message={m.id}
      onClickCapture={onClickCapture}
      onDoubleClick={onDoubleClick}
      onContextMenu={onContextMenu}
      onMouseDown={onMouseDown}
      onAuxClick={onAuxClick}
      onKeyDown={onKeyDown}
    >
      {selecting && (
        <input
          type="checkbox"
          className="msg-check"
          aria-label="Select this message"
          checked={chosen}
          disabled={!choosable}
          onChange={choose}
        />
      )}
      {reserveAvatar && !me && (
        <span className="msg-avatar">
          {lastInGroup && (
            <Avatar name={m.sender.name} seed={m.sender.id} url={m.sender.avatar_url} size={28} />
          )}
        </span>
      )}
      <div className="msg-body">
        {showSender && (
          <span
            className="msg-sender"
            style={{ '--sender': avatarColor(m.sender.id) } as CSSProperties}
          >
            <bdi>{displayName(m.sender.name)}</bdi>
          </span>
        )}
        <div className="msg-line">
          <div className="msg-content">
            <ForwardedLabel message={m} />
            {!m.deleted && (album ? <Album messages={album} /> : <AttachmentList message={m} />)}
            <ContactCards message={m} />
            <ViewOnceCard message={m} />
            {!m.deleted && m.location && <LocationCard location={m.location} />}
            {!m.deleted && m.poll && <PollView message={m} />}
            {showBubble && (
              <div
                ref={bubble}
                className={`bubble ${big ? 'big' : ''} ${m.deleted ? 'deleted' : ''}`}
                title={fullDate(m.timestamp)}
              >
                {m.reply_to && !m.deleted && <Quote message={m} />}
                {m.deleted ? (
                  <>
                    <Ban size={13} aria-hidden="true" /> Message deleted
                  </>
                ) : (
                  <Foldable message={m} open={highlighted}>
                    {content}
                  </Foldable>
                )}
                {m.edited_at && !m.deleted && (
                  <button
                    type="button"
                    className="edited"
                    title={`Edited after ${formatSpan(m.edited_at - m.timestamp)}`}
                    onClick={() => useStore.getState().openDialog({ type: 'edits', message: m })}
                  >
                    edited
                  </button>
                )}
                {!m.deleted && !big && (
                  <time className="bubble-time" aria-hidden="true">
                    {formatClock(m.timestamp)}
                  </time>
                )}
              </div>
            )}
            {code && <CodeButton code={code} />}
            {!m.deleted && m.reply_to && !showBubble && <Quote message={m} standalone />}
            {!m.deleted && m.previews?.slice(0, 2).map((p) => <LinkCard key={p.url} preview={p} />)}
          </div>
          {!m.deleted && (settled || m.status === 'failed') && (
            <Toolbar
              message={m}
              context={context}
              onReply={onReply}
              onOpen={(el, mode) => openMenu({ el }, mode)}
            />
          )}
          {!timeUnder && !m.deleted && (
            <time className="msg-time" dateTime={new Date(m.timestamp).toISOString()}>
              {formatClock(m.timestamp)}
            </time>
          )}
        </div>
        {translation && <TranslationView value={translation} onHide={() => setTranslation(null)} />}
        {m.reactions.length > 0 && <Reactions message={m} />}
        {context === 'timeline' && !inOpenThread && (m.thread_count ?? 0) > 0 && (
          <button
            type="button"
            className="thread-link"
            onClick={() => useStore.getState().setSide({ type: 'thread', root: m })}
          >
            <MessagesSquare size={13} aria-hidden="true" />
            {m.thread_count === 1 ? '1 reply' : `${m.thread_count} replies`}
          </button>
        )}
        {m.status === 'failed' && <FailedLine message={m} />}
        {showMeta && !m.deleted && (
          <MetaLine
            message={m}
            withState={showStatus}
            readAt={readAt}
            seenBy={seenBy}
            showTime={timeUnder}
          />
        )}
      </div>
      {menu && (
        <MessageMenu
          message={target}
          state={menu}
          context={context}
          onReply={onReply}
          onTranslate={startTranslation}
          onSelect={choose}
          onMode={(mode) => setMenu({ ...menu, mode })}
          onClose={() => setMenu(null)}
        />
      )}
    </div>
  )
})

function Quote({ message, standalone = false }: { message: Message; standalone?: boolean }) {
  const quoted = message.reply_to
  if (!quoted) return null
  return (
    <button
      type="button"
      className={`quote ${standalone ? 'standalone' : ''}`}
      aria-label={`Go to the message from ${displayName(quoted.sender_name)}`}
      onClick={() =>
        void useStore.getState().openMessage({ id: quoted.id, chat_id: message.chat_id })
      }
    >
      <b className="truncate">
        <bdi>{displayName(quoted.sender_name)}</bdi>
      </b>
      <span className="truncate">
        <bdi>{displayName(quoted.text) || 'Attachment'}</bdi>
      </span>
    </button>
  )
}

function TranslationView({ value, onHide }: { value: Translation; onHide: () => void }) {
  const language = useStore((s) => s.prefs.language)
  return (
    <div
      className={`translation ${value.state}`}
      role={value.state === 'error' ? 'alert' : undefined}
    >
      <span className="translation-label">
        {value.state === 'error' ? 'Could not translate' : `Translated to ${language}`}
        <button type="button" className="link-btn" onClick={onHide}>
          Hide
        </button>
      </span>
      {value.state === 'busy' ? (
        <span className="spinner" role="status" aria-label="Translating" />
      ) : (
        <span>{value.text}</span>
      )}
    </div>
  )
}

function Toolbar(props: {
  message: Message
  context: 'timeline' | 'panel'
  onReply?: (message: Message) => void
  onOpen: (el: HTMLElement, mode: MenuMode) => void
}) {
  const { message, context, onReply, onOpen } = props
  const caps = useStore((s) => s.chats[message.chat_id]?.capabilities)
  const settled = isSettled(message)
  const t3 = useT3()
  const reply = (): void => (onReply ? onReply(message) : useStore.getState().setReplyTo(message))
  return (
    <div className="msg-actions">
      {settled && caps?.react && (
        <button
          type="button"
          className="mini-btn"
          aria-label="React"
          title="React"
          onClick={(e) => onOpen(e.currentTarget, 'react')}
        >
          <SmilePlus size={15} />
        </button>
      )}
      {settled && caps?.reply && (
        <button type="button" className="mini-btn" aria-label="Reply" title="Reply" onClick={reply}>
          <Reply size={15} />
        </button>
      )}
      {t3 && settled && !isViewOnce(message) && (
        <button
          type="button"
          className="mini-btn"
          aria-label="Send to T3 Code"
          title="To the T3 Code thread you opened last (middle mouse button)"
          onClick={() => void quickT3(message)}
        >
          <SquareTerminal size={15} />
        </button>
      )}
      <button
        type="button"
        className="mini-btn"
        aria-label="More"
        aria-haspopup="menu"
        title="More"
        data-context={context}
        onClick={(e) => onOpen(e.currentTarget, 'menu')}
      >
        <MoreHorizontal size={15} />
      </button>
    </div>
  )
}

function Reactions({ message }: { message: Message }) {
  const canReact = useStore((s) => s.chats[message.chat_id]?.capabilities.react ?? false)
  const [open, setOpen] = useState<{ el: HTMLElement; key: string } | null>(null)
  return (
    <div className="reactions">
      {message.reactions.map((r) => {
        const who = r.senders.length > 0 ? r.senders.join(', ') : ''
        return (
          <button
            key={r.key}
            type="button"
            aria-pressed={r.me}
            aria-haspopup="dialog"
            title={who}
            aria-label={`${r.key}, ${r.count}${who ? `: ${who}` : ''}`}
            onClick={(event) => setOpen({ el: event.currentTarget, key: r.key })}
          >
            {r.key}
            {r.count > 1 && <span>{r.count}</span>}
          </button>
        )
      })}
      {open && message.reactions.length > 0 && (
        <ReactionList
          message={message}
          anchor={open.el}
          start={open.key}
          canReact={canReact}
          onClose={() => setOpen(null)}
        />
      )}
    </div>
  )
}
