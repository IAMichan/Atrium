import { Check, ChevronDown, Inbox as InboxIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { NetworkBadge } from '@/components/NetworkBadge'
import { Popover } from '@/components/Popover'
import { useRail } from '@/hooks/useRail'
import { useStore } from '@/store'
import { LabelIcon } from './labelIcon'
import { AccountBadge } from './Rail'

interface Props {
  title: string
  /** Nothing is picked: the list shows all chats. */
  all: boolean
  onAll: () => void
}

/** On a phone: the title above the chats. A tap on it gives the networks and labels to choose from. */
export function NetworkMenu({ title, all, onAll }: Props) {
  const { networkList, labelList, unread } = useRail()
  const networkFilter = useStore((s) => s.networkFilter)
  const accountFilter = useStore((s) => s.accountFilter)
  const labelFilter = useStore((s) => s.labelFilter)
  const hidden = useStore((s) => s.prefs.hiddenAccounts)
  const photos = useStore((s) => s.prefs.accountPhotos)
  const { setNetworkFilter, setLabelFilter } = useStore.getState()
  if (networkList.length + labelList.length < 2) return <h1 className="truncate">{title}</h1>

  const warn = networkList.some((n) => n.problem)
  return (
    <h1 className="inbox-pick">
      <Popover
        label="Networks and labels"
        align="start"
        trigger={(p) => (
          <button type="button" {...p}>
            <span className="truncate">{title}</span>
            <ChevronDown size={18} aria-hidden="true" />
            {warn && <span className="inbox-pick-warn" role="img" aria-label="needs attention" />}
          </button>
        )}
      >
        {(close) => {
          const item = (
            key: string,
            icon: ReactNode,
            name: string,
            on: boolean,
            pick: () => void,
            hint?: ReactNode,
          ) => (
            <button
              key={key}
              type="button"
              className="menu-item"
              role="menuitemradio"
              aria-checked={on}
              onClick={() => {
                close()
                pick()
              }}
            >
              {icon}
              <span className="truncate">{name}</span>
              {on ? (
                <Check size={14} className="menu-check" aria-hidden="true" />
              ) : (
                !!hint && <span className="hint">{hint}</span>
              )}
            </button>
          )
          return (
            <>
              {item('all', <InboxIcon size={20} aria-hidden="true" />, 'All chats', all, onAll)}
              {networkList.length > 0 && <div className="menu-sep" role="separator" />}
              {networkList.map((n) =>
                item(
                  n.account ?? n.id,
                  <span
                    className={`inbox-pick-icon ${hidden.includes(n.accountId) ? 'hidden-inbox' : ''}`}
                  >
                    <NetworkBadge id={n.id} size={20} />
                    <AccountBadge
                      mark={n.mark}
                      color={n.color}
                      photo={photos ? n.photo : undefined}
                    />
                  </span>,
                  n.name,
                  networkFilter === n.id && accountFilter === n.account,
                  () => {
                    setLabelFilter(null)
                    setNetworkFilter(n.id, n.account)
                  },
                  n.problem
                    ? 'needs attention'
                    : n.account
                      ? unread.byAccount.get(n.account)
                      : unread.byNetwork.get(n.id),
                ),
              )}
              {labelList.length > 0 && <div className="menu-sep" role="separator" />}
              {labelList.map((label) =>
                item(
                  label.id,
                  <span className="inbox-pick-icon">
                    <LabelIcon label={label} size={20} />
                  </span>,
                  label.name,
                  labelFilter === label.id,
                  () => {
                    setNetworkFilter(null)
                    setLabelFilter(label.id)
                  },
                  unread.byLabel.get(label.id),
                ),
              )}
            </>
          )
        }}
      </Popover>
    </h1>
  )
}
