import { Mail, PenLine } from 'lucide-react'
import { useEffect } from 'react'
import { useStore } from '@/store'
import { Composer } from './Composer'
import { Mailboxes } from './Mailboxes'
import { MailList } from './MailList'
import { Reader } from './Reader'
import { WebMail } from './WebMail'

export function MailPage() {
  const loaded = useStore((s) => s.mail.loaded)
  const none = useStore((s) => s.mail.boxes.length === 0)
  const web = useStore((s) => {
    const box = s.mail.boxes.find((b) => b.id === s.mail.view.mailbox)
    return box?.kind === 'web' ? box : null
  })
  const onlyWeb = useStore((s) => s.mail.boxes.every((b) => b.kind === 'web'))
  const openId = useStore((s) => s.mail.openId)
  const composing = useStore((s) => s.mail.composing)

  // With web mailboxes only there are no messages here to put together.
  useEffect(() => {
    const { mail, openMail } = useStore.getState()
    const first = mail.boxes[0]
    if (loaded && onlyWeb && first && !mail.view.mailbox)
      openMail({ mailbox: first.id, folder: null })
  }, [loaded, onlyWeb])

  if (loaded && none) return <Welcome />
  return (
    <main className={`mail${openId || composing ? ' reading' : ''}${web ? ' has-web' : ''}`}>
      <Mailboxes />
      {web && !composing ? (
        <WebMail key={web.id} box={web} />
      ) : (
        <>
          {!web && <MailList />}
          {composing ? (
            <Composer key={composing} id={composing} />
          ) : openId ? (
            <Reader key={openId} id={openId} />
          ) : (
            <Nothing />
          )}
        </>
      )}
    </main>
  )
}

function Nothing() {
  return (
    <section className="mail-reader">
      <div className="empty">
        <h2>No mail open</h2>
        <p>Choose a mail on the left, or press J and K to go through them.</p>
        <button className="btn" onClick={() => useStore.getState().startMail({})}>
          <PenLine size={15} aria-hidden="true" /> New mail
        </button>
      </div>
    </section>
  )
}

function Welcome() {
  return (
    <main className="mail">
      <div className="empty mail-welcome">
        <Mail size={36} strokeWidth={1.5} aria-hidden="true" />
        <h2>Your mail next to your chats</h2>
        <p>
          Add Outlook, Gmail or any other mailbox. Atrium talks to your mail provider directly:
          nothing goes through a server of ours.
        </p>
        <button
          className="btn primary"
          onClick={() => useStore.getState().openDialog({ type: 'mail-add' })}
        >
          Add mailbox
        </button>
      </div>
    </main>
  )
}
