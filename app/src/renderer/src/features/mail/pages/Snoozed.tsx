import { CalendarClock, Inbox } from 'lucide-react'
import { useEffect } from 'react'
import { getClient } from '@/api/session'
import { useNow } from '@/hooks/useNow'
import { formatWake } from '@/lib/time'
import { useStore } from '@/store'
import { askSnooze } from '../later'
import { LineTool, MailLine, Page, PageState, useMailData } from './kit'

export default function Snoozed() {
  const mail = useMailData(() => getClient().mail.snoozed())
  const now = useNow()
  const { adoptMail, snoozeMail } = useStore.getState()
  useEffect(() => {
    if (mail.data) adoptMail(mail.data)
  }, [mail.data, adoptMail])
  return (
    <Page title="Snoozed" sub="Mail that comes back to the inbox by itself.">
      <PageState
        from={mail}
        empty={
          <>
            <h2>Nothing is snoozed</h2>
            <p>Press H on a mail in the inbox to see it again when it suits you.</p>
          </>
        }
      />
      <ul className="mail-lines">
        {mail.data?.map((m) => (
          <MailLine key={m.id} m={m} time={formatWake(m.snoozed_until ?? 0, now)}>
            <LineTool icon={CalendarClock} label="Another time" onClick={() => askSnooze([m.id])} />
            <LineTool
              icon={Inbox}
              label="Back to the inbox now"
              onClick={() => void snoozeMail([m.id], 0)}
            />
          </MailLine>
        ))}
      </ul>
    </Page>
  )
}
