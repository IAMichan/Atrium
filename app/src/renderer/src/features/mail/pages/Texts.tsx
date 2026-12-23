import { Plus, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { getClient } from '@/api/session'
import type { Mailbox, MailTemplate } from '@/api/mail'
import { useStore } from '@/store'
import { useAction } from '../../dialogs/kit'
import { BoxMark } from '../BoxMark'
import { mailTextsChanged } from '../templates'
import { Line, LineTool, Page, Section, useMailData } from './kit'

export default function Texts() {
  const templates = useMailData(() => getClient().mail.templates())
  const boxes = useStore((s) => s.mail.boxes)
  const { openDialog } = useStore.getState()
  return (
    <Page title="Signatures and templates" sub="Text that you do not want to type again.">
      <Section title="Signatures">
        <ul className="mail-lines">
          {boxes
            .filter((b) => b.kind === 'imap')
            .map((b) => (
              <Signature key={b.id} box={b} />
            ))}
        </ul>
      </Section>
      <Section
        title="Templates"
        action={
          <button className="btn" onClick={() => openDialog({ type: 'mail-template', start: {} })}>
            <Plus size={15} aria-hidden="true" /> New template
          </button>
        }
      >
        {templates.data?.length === 0 && (
          <p className="mail-page-note">
            No templates yet. Make one for an answer that you give more often.
          </p>
        )}
        <ul className="mail-lines">
          {templates.data?.map((t) => (
            <Template key={t.id} t={t} />
          ))}
        </ul>
      </Section>
    </Page>
  )
}

function Template({ t }: { t: MailTemplate }) {
  const { openDialog } = useStore.getState()
  return (
    <Line
      title={t.name}
      sub={[t.subject, t.text.replace(/\s+/g, ' ')].filter(Boolean).join(' · ')}
      onOpen={() => openDialog({ type: 'mail-template', start: t })}
    >
      <LineTool
        icon={Trash2}
        label={`Remove ${t.name}`}
        onClick={() =>
          openDialog({
            type: 'confirm',
            title: `Remove the template ${t.name}?`,
            text: 'Mail that you wrote with it stays as it is.',
            action: 'Remove',
            danger: true,
            run: async () => {
              await getClient().mail.removeTemplate(t.id)
              mailTextsChanged()
            },
          })
        }
      />
    </Line>
  )
}

function Signature({ box }: { box: Mailbox }) {
  const saved = useStore((s) => s.mail.signatures[box.id])
  const [text, setText] = useState(saved ?? '')
  const { busy, error, run } = useAction()
  useEffect(() => {
    void useStore.getState().mailSignature(box.id)
  }, [box.id])
  useEffect(() => setText(saved ?? ''), [saved])
  const save = (): void =>
    void run(async () => {
      const { text: now } = await getClient().mail.setSignature(box.id, text.trimEnd())
      useStore.setState((s) => ({
        mail: { ...s.mail, signatures: { ...s.mail.signatures, [box.id]: now } },
      }))
      useStore.getState().showToast('Signature saved')
    })
  const changed = saved !== undefined && text.trimEnd() !== saved
  return (
    <li className="mail-line mail-sign">
      <BoxMark box={box} size={34} />
      <div>
        <label htmlFor={`sign-${box.id}`}>
          <b>{box.name}</b> <span>{box.email}</span>
        </label>
        <textarea
          id={`sign-${box.id}`}
          className="input dlg-textarea"
          rows={Math.min(8, Math.max(2, text.split('\n').length))}
          disabled={saved === undefined}
          placeholder="No signature"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        {error && (
          <p className="warn" role="alert">
            {error}
          </p>
        )}
      </div>
      <button className="btn" disabled={!changed || busy} onClick={save}>
        {busy ? 'Saving…' : 'Save'}
      </button>
    </li>
  )
}
