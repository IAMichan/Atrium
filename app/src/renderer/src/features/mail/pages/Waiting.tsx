import { getClient } from '@/api/session'
import { FollowLine } from './lines'
import { Page, PageState, Section, useMailData } from './kit'

export default function Waiting() {
  const mail = useMailData(() => getClient().mail.followUps())
  const due = mail.data?.filter((f) => f.state === 'due') ?? []
  const open = mail.data?.filter((f) => f.state !== 'due') ?? []
  return (
    <Page
      title="Waiting for an answer"
      sub="Mail that you sent. When an answer comes in, it goes from this list by itself."
    >
      <PageState
        from={mail}
        empty={
          <>
            <h2>You are waiting for nobody</h2>
            <p>Use the bell while you write, or on a mail that you sent.</p>
          </>
        }
      />
      {due.length > 0 && (
        <Section title="Nobody answered yet">
          <ul className="mail-lines">
            {due.map((f) => (
              <FollowLine key={f.id} f={f} />
            ))}
          </ul>
        </Section>
      )}
      {open.length > 0 && (
        <Section title="Still time">
          <ul className="mail-lines">
            {open.map((f) => (
              <FollowLine key={f.id} f={f} />
            ))}
          </ul>
        </Section>
      )}
    </Page>
  )
}
