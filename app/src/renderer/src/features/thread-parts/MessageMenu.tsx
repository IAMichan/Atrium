import { useT3 } from '@/lib/t3'
import {
  AlarmClock,
  ListChecks,
  Bookmark,
  BookmarkMinus,
  Copy,
  Download,
  Forward,
  Image as ImageIcon,
  Info,
  Languages,
  Mail,
  MessagesSquare,
  Pencil,
  Plus,
  Reply,
  RotateCcw,
  TextSelect,
  SquareTerminal,
  Trash2,
} from 'lucide-react'
import type { ReactNode } from 'react'
import type { Message } from '@/api/types'
import { EmojiGrid } from '@/components/EmojiGrid'
import { QUICK_REACTIONS } from '@/lib/app'
import { useStore } from '@/store'
import { Floating, type Anchor } from './Floating'
import { useSecret } from './hooks'
import { mailMessage } from '../mail/share'
import { copyPicture, isPicture, saveAttachments } from './save'
import { isViewOnce } from './ViewOnce'

export type MenuMode = 'menu' | 'react'

export interface MenuState {
  anchor: Anchor
  mode: MenuMode
  /** Text that was selected inside the message when the menu opened. */
  selection: string
  /** The attachment under the mouse when the menu opened. */
  attachmentId?: string
}

interface Props {
  message: Message
  state: MenuState
  context: 'timeline' | 'panel'
  /** Replaces the default reply, for a reply box that is not the main composer. */
  onReply?: (message: Message) => void
  onTranslate: () => void
  onSelect: () => void
  onMode: (mode: MenuMode) => void
  onClose: () => void
}

export const isSettled = (m: Message): boolean => m.status !== 'pending' && m.status !== 'failed'

/** What can be done to a message, as the network and the message state allow it. */
export function MessageMenu({
  message,
  state,
  context,
  onReply,
  onTranslate,
  onSelect,
  onMode,
  onClose,
}: Props) {
  const caps = useStore((s) => s.chats[message.chat_id]?.capabilities)
  const aiReady = useSecret('ai')
  const t3 = useT3()
  const chatKey = useStore((s) => s.activeKey)
  // A window with one chat has no place to write a mail.
  const canMail = useStore((s) => !s.soloKey && s.mail.boxes.some((b) => b.kind === 'imap'))
  const { toggleReaction, setReplyTo, setEditing, toggleBookmark, openDialog, setSide, showToast } =
    useStore.getState()

  if (state.mode === 'react') {
    return (
      <Floating
        key="react"
        anchor={state.anchor}
        label="Pick a reaction"
        className="float-picker"
        side="top"
        onClose={onClose}
      >
        <EmojiGrid
          quick
          onPick={(emoji) => {
            onClose()
            void toggleReaction(message, emoji)
          }}
        />
      </Floating>
    )
  }

  const me = message.sender.is_me
  const settled = isSettled(message)
  const failed = message.status === 'failed'
  const live = !message.deleted
  const hasText = message.text !== '' && !isViewOnce(message)
  const media = message.attachments.filter((a) => !a.state && !a.url.startsWith('blob:'))
  // With more than one, only the picture that was clicked: "copy" cannot mean all of them.
  const target = media.length === 1 ? media[0] : media.find((a) => a.id === state.attachmentId)
  const picture = target && isPicture(target) ? target : undefined

  const run = (action: () => void) => (): void => {
    onClose()
    action()
  }
  const copy = (text: string) => (): void => {
    navigator.clipboard.writeText(text).then(
      () => showToast('Copied'),
      () => showToast('Could not copy', { tone: 'error' }),
    )
  }

  const items: ReactNode[] = []
  const add = (
    id: string,
    icon: ReactNode,
    label: string,
    action: () => void,
    options: { danger?: boolean; keepOpen?: boolean } = {},
  ): void => {
    items.push(
      <button
        key={id}
        type="button"
        role="menuitem"
        className={`menu-item ${options.danger ? 'danger' : ''}`}
        onClick={options.keepOpen ? action : run(action)}
      >
        {icon} {label}
      </button>,
    )
  }
  const sep = (id: string): void => {
    items.push(<hr key={id} className="menu-sep" />)
  }

  if (failed && live) {
    add(
      'retry',
      <RotateCcw size={15} />,
      'Try again',
      () => void useStore.getState().retrySend(message),
    )
    sep('s0')
  }
  if (live && settled && caps?.reply) {
    add('reply', <Reply size={15} />, 'Reply', () =>
      onReply ? onReply(message) : setReplyTo(message),
    )
  }
  if (live && settled && caps?.threads && context === 'timeline') {
    add('thread', <MessagesSquare size={15} />, 'Reply in thread', () =>
      setSide({ type: 'thread', root: message }),
    )
  }
  if (live && settled && !message.poll && !isViewOnce(message)) {
    add('forward', <Forward size={15} />, 'Forward', () => openDialog({ type: 'forward', message }))
  }
  if (canMail && live && settled && !message.poll && !isViewOnce(message)) {
    add('mail', <Mail size={15} />, 'Send as mail…', () => void mailMessage(message))
  }
  if (t3 && chatKey && live && settled && !isViewOnce(message)) {
    add('t3', <SquareTerminal size={15} />, 'Send to T3 Code…', () =>
      openDialog({ type: 't3', key: chatKey, message }),
    )
  }
  if (context === 'timeline' && live && settled && !isViewOnce(message)) {
    add('select', <ListChecks size={15} />, 'Select', () => onSelect())
  }
  sep('s1')
  if (live && hasText) add('copy', <Copy size={15} />, 'Copy text', copy(message.text))
  if (live && state.selection) {
    add('copysel', <TextSelect size={15} />, 'Copy selection', copy(state.selection))
  }
  if (live && hasText && aiReady) {
    add('translate', <Languages size={15} />, 'Translate', onTranslate)
  }
  if (live && picture) {
    add('copyimage', <ImageIcon size={15} />, 'Copy image', () => void copyPicture(picture))
    add('saveimage', <Download size={15} />, 'Save image', () => void saveAttachments([picture]))
  }
  if (live && media.length > (picture ? 1 : 0)) {
    add(
      'save',
      <Download size={15} />,
      media.length > 1 ? 'Save files' : 'Save file',
      () => void saveAttachments(media),
    )
  }
  sep('s2')
  if (live && settled) {
    add(
      'bookmark',
      message.bookmarked_at ? <BookmarkMinus size={15} /> : <Bookmark size={15} />,
      message.bookmarked_at ? 'Remove bookmark' : 'Bookmark',
      () => void toggleBookmark(message),
    )
    add('remind', <AlarmClock size={15} />, 'Remind me', () =>
      openDialog({ type: 'remind', message }),
    )
  }
  if (live && settled && me && caps?.edit && hasText && !message.poll) {
    add('edit', <Pencil size={15} />, 'Edit', () => setEditing(message))
  }
  if (live && settled && me && caps?.delete) {
    sep('s3')
    add(
      'delete',
      <Trash2 size={15} />,
      'Delete',
      () =>
        openDialog({
          type: 'confirm',
          title: 'Delete this message?',
          text: 'It is removed for everyone in this chat. This cannot be undone.',
          action: 'Delete',
          danger: true,
          run: () => useStore.getState().deleteMessage(message),
        }),
      { danger: true },
    )
  }
  if (failed && live) {
    sep('s4')
    add(
      'discard',
      <Trash2 size={15} />,
      'Discard',
      () => useStore.setState((s) => ({ messages: dropFailed(s.messages, message) })),
      { danger: true },
    )
  }

  if (live && settled) {
    add('info', <Info size={15} />, 'Info', () => openDialog({ type: 'message-info', message }))
  }

  const canReact = live && settled && caps?.react
  const trimmed = trimSeparators(items)
  if (!canReact && trimmed.length === 0) return null

  return (
    <Floating
      key="menu"
      anchor={state.anchor}
      label="Message actions"
      className="float-menu"
      side="bottom"
      onClose={onClose}
    >
      {canReact && (
        <div className="menu-react">
          {QUICK_REACTIONS.map((e) => {
            const mine = message.reactions.some((r) => r.key === e && r.me)
            return (
              <button
                type="button"
                key={e}
                aria-label={`React with ${e}`}
                aria-pressed={mine}
                onClick={run(() => void toggleReaction(message, e))}
              >
                {e}
              </button>
            )
          })}
          <button type="button" aria-label="More reactions" onClick={() => onMode('react')}>
            <Plus size={16} />
          </button>
        </div>
      )}
      <div role="menu" aria-label="Message actions">
        {trimmed}
      </div>
    </Floating>
  )
}

function trimSeparators(items: ReactNode[]): ReactNode[] {
  const out: ReactNode[] = []
  for (const item of items) {
    const isSep = typeof item === 'object' && item !== null && 'type' in item && item.type === 'hr'
    if (isSep && (out.length === 0 || (out.at(-1) as { type?: string } | undefined)?.type === 'hr'))
      continue
    out.push(item)
  }
  const last = out.at(-1)
  if (typeof last === 'object' && last !== null && 'type' in last && last.type === 'hr') out.pop()
  return out
}

function dropFailed(
  messages: Record<string, Message[]>,
  message: Message,
): Record<string, Message[]> {
  const list = messages[message.chat_id]
  if (!list) return messages
  return { ...messages, [message.chat_id]: list.filter((m) => m.id !== message.id) }
}
