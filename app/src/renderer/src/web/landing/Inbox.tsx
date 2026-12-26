import { Mic, Plus, Search, Smile } from 'lucide-react'
import { useState } from 'react'
import { Logo } from '@/components/Logo'
import { NetworkBadge } from '@/components/NetworkBadge'
import { Face, type Person } from './Face'

interface Chat {
  name: string
  network: string
  via: string
  who?: Person
  /** For a group. */
  mark?: string
  time: string
  unread?: number
  lines: { text: string; mine?: boolean }[]
}

const CHATS: Chat[] = [
  {
    name: 'Sanne Verhoef',
    network: 'whatsapp',
    via: 'WhatsApp',
    who: 'sanne',
    time: '09:43',
    unread: 2,
    lines: [
      { text: 'Look how clear the water is already' },
      { text: 'Wow. Okay, packing my swimming stuff.', mine: true },
      { text: 'Can you bring the good coffee? They only have instant there' },
      { text: 'And maybe a board game for the evening' },
    ],
  },
  {
    name: 'design-review',
    network: 'slack',
    via: 'Slack',
    mark: 'DR',
    time: '09:30',
    unread: 4,
    lines: [
      { text: 'The new header is up. Two versions, same colours.' },
      { text: 'The second one. It breathes more.', mine: true },
      { text: 'Any last thoughts before we ship it?' },
    ],
  },
  {
    name: 'Jonas Lind',
    network: 'telegram',
    via: 'Telegram',
    who: 'jonas',
    time: '08:52',
    unread: 1,
    lines: [
      { text: 'Did the parts arrive?', mine: true },
      { text: 'Yes, soldering it tonight. First real test on Friday' },
    ],
  },
  {
    name: 'Emma Clarke',
    network: 'signal',
    via: 'Signal',
    who: 'emma',
    time: '08:14',
    lines: [
      { text: 'Train gets in at ten past six' },
      { text: 'I will be on the platform', mine: true },
    ],
  },
  {
    name: 'Tom Bakker',
    network: 'instagram',
    via: 'Instagram',
    who: 'tom',
    time: 'Yesterday',
    lines: [
      { text: 'This place has the best soup in town' },
      { text: 'Lunch on Thursday?', mine: true },
    ],
  },
  {
    name: 'Ben Okafor',
    network: 'discord',
    via: 'Discord',
    who: 'ben',
    time: 'Yesterday',
    lines: [
      { text: 'Same time on Sunday?' },
      { text: 'Yes! I will do the sound again', mine: true },
    ],
  },
]

/** The inbox itself, small enough to look around in: every chat opens. */
export function Inbox() {
  const [open, setOpen] = useState(0)
  const chat = CHATS[open] as Chat
  return (
    <div className="land-inbox" role="group" aria-label="Atrium with sample chats">
      <div className="land-rail" aria-hidden="true">
        <Logo size={30} />
        {['whatsapp', 'telegram', 'slack', 'signal', 'instagram', 'discord'].map((id) => (
          <NetworkBadge key={id} id={id} size={24} brand />
        ))}
      </div>
      <div className="land-list">
        <div className="land-search" aria-hidden="true">
          <Search size={15} />
          <span>Search or run…</span>
          <kbd>Ctrl K</kbd>
        </div>
        {CHATS.map((c, i) => (
          <button
            key={c.name}
            type="button"
            className="land-row"
            aria-pressed={i === open}
            style={{ '--i': i } as React.CSSProperties}
            onClick={() => setOpen(i)}
          >
            <Portrait chat={c} />
            <span className="land-row-text">
              <b>{c.name}</b>
              <small>{c.lines.at(-1)?.text}</small>
            </span>
            <span className="land-row-side">
              <time>{c.time}</time>
              {!!c.unread && i !== open && <i>{c.unread}</i>}
            </span>
          </button>
        ))}
      </div>
      <div className="land-thread">
        <header>
          <Portrait chat={chat} />
          <span>
            <b>{chat.name}</b>
            <small>{chat.via}</small>
          </span>
        </header>
        <div className="land-lines" key={open} aria-live="polite">
          {chat.lines.map((line, i) => (
            <p
              key={line.text}
              className={line.mine ? 'mine' : undefined}
              style={{ '--i': i } as React.CSSProperties}
            >
              {line.text}
            </p>
          ))}
        </div>
        <div className="land-composer" aria-hidden="true">
          <Plus size={18} />
          <span>{`Message via ${chat.via}`}</span>
          <Smile size={18} />
          <Mic size={18} />
        </div>
      </div>
    </div>
  )
}

function Portrait({ chat }: { chat: Chat }) {
  return (
    <span className="land-portrait" aria-hidden="true">
      {chat.who ? <Face who={chat.who} /> : <span>{chat.mark}</span>}
      <NetworkBadge id={chat.network} size={17} brand />
    </span>
  )
}
