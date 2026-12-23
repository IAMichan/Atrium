import { StatsPage } from './stats/StatsPage'
import { useEffect } from 'react'
import { useActiveConversation } from '@/hooks/useConversations'
import { isWebVersion } from '@/lib/web'
import { useStore } from '@/store'
import { AddAccount } from './AddAccount'
import { Conversation } from './Conversation'
import { Inbox } from './Inbox'
import { MailPage } from './mail/MailPage'
import { MoveAccounts } from './MoveAccounts'
import { OnComputerOnly } from './OnComputerOnly'
import { Rail } from './Rail'
import { Settings } from './Settings'
import { StatusPage } from './Status'

/** The drag area at the top of the window. A window that shows one chat names it here. */
export function TitleBar() {
  const solo = useStore((s) => s.soloKey !== null)
  const active = useActiveConversation()
  const title = solo ? active?.title : undefined
  useEffect(() => {
    document.title = title ? `${title} · Atrium` : 'Atrium'
  }, [title])
  return (
    <div className="titlebar">
      {title && <span className="titlebar-title truncate">{title}</span>}
    </div>
  )
}

export function Shell() {
  const view = useStore((s) => s.view)
  const status = useStore((s) => s.coreStatus)
  const agentLogin = useStore((s) => s.agentLogin?.id)
  // In the browser, networks can be connected on an always-on Atrium only.
  const elsewhere = useStore((s) => isWebVersion && !s.health?.always_on)
  const finding = useStore((s) => s.side?.type === 'find')
  const wide = useStore((s) => s.inboxHidden && s.activeKey !== null)
  return (
    <>
      {status !== 'ready' && (
        <div className="banner" role="status">
          <span className="spinner" /> The core stopped and is starting again. Your messages are
          safe.
        </div>
      )}
      <div className={finding ? 'shell find-open' : 'shell'}>
        <Rail />
        {(elsewhere && view === 'add-account') || (isWebVersion && view === 'move-accounts') ? (
          <OnComputerOnly />
        ) : view === 'add-account' ? (
          <AddAccount key={agentLogin} />
        ) : view === 'move-accounts' ? (
          <MoveAccounts key={agentLogin} />
        ) : view === 'settings' ? (
          <Settings />
        ) : view === 'mail' ? (
          <MailPage />
        ) : view === 'status' ? (
          <StatusPage />
        ) : view === 'stats' ? (
          <StatsPage />
        ) : (
          <>
            {!wide && <Inbox />}
            <Conversation />
          </>
        )}
      </div>
    </>
  )
}
