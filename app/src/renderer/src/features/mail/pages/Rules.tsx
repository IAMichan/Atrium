import { Tick } from '@/components/Tick'
import { ArrowDown, ArrowUp, Pencil, Plus, Trash2, Undo2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { getClient } from '@/api/session'
import type { MailRule, MailRuleLog } from '@/api/mail'
import { useNow } from '@/hooks/useNow'
import { td } from '@/lib/i18n'
import { folderName, personName } from '@/lib/mail'
import { emptyRule, thenLines, whenLines } from '@/lib/mailRules'
import { formatRelative } from '@/lib/time'
import { useStore } from '@/store'
import { BoxTag } from '../BoxMark'
import { attempt, Line, LineTool, Page, PageState, Section, useBoxOf, useMailData } from './kit'

const LOG_SHOWN = 20

export default function Rules() {
  const rules = useMailData(() => getClient().mail.rules())
  const log = useMailData(() => getClient().mail.ruleLog())
  const [all, setAll] = useState(false)
  const { openDialog } = useStore.getState()
  const list = rules.data ?? []
  const lines = log.data ?? []

  const move = (at: number, by: 1 | -1): void => {
    const ids = list.map((r) => r.id)
    const [id] = ids.splice(at, 1)
    if (id) ids.splice(at + by, 0, id)
    attempt(getClient().mail.orderRules(ids))
  }

  return (
    <Page
      title="Rules"
      sub="What Atrium does with new mail by itself, from top to bottom. Nothing is ever deleted for good."
      actions={
        <button
          className="btn primary"
          onClick={() => openDialog({ type: 'mail-rule', rule: emptyRule() })}
        >
          <Plus size={15} aria-hidden="true" /> New rule
        </button>
      }
    >
      <PageState
        from={rules}
        empty={
          <>
            <h2>No rules yet</h2>
            <p>A rule can archive receipts, star mail from somebody or keep newsletters quiet.</p>
          </>
        }
      />
      <ol className="mail-lines">
        {list.map((r, i) => (
          <RuleLine key={r.id} r={r} at={i} count={list.length} onMove={move} />
        ))}
      </ol>
      {lines.length > 0 && (
        <Section title="What they did">
          <ul className="mail-lines">
            {lines.slice(0, all ? undefined : LOG_SHOWN).map((l) => (
              <LogLine key={l.n} l={l} />
            ))}
          </ul>
          {!all && lines.length > LOG_SHOWN && (
            <button className="btn" onClick={() => setAll(true)}>
              Show all
            </button>
          )}
        </Section>
      )}
    </Page>
  )
}

function useFolders(mailbox: string | undefined) {
  useEffect(() => {
    const s = useStore.getState()
    if (mailbox && !s.mail.folders[mailbox]) void s.loadMailFolders(mailbox)
  }, [mailbox])
  return useStore((s) => (mailbox ? s.mail.folders[mailbox] : undefined))
}

function RuleLine({
  r,
  at,
  count,
  onMove,
}: {
  r: MailRule
  at: number
  count: number
  onMove: (at: number, by: 1 | -1) => void
}) {
  const box = useBoxOf(r.mailbox_id ?? '')
  const folders = useFolders(r.then.folder_id ? r.mailbox_id : undefined)
  const { openDialog } = useStore.getState()
  const { mail } = getClient()
  const name = r.name || 'Rule without a name'
  // The switch answers at once; the page reads the rules again after that.
  const [on, setOn] = useState(r.enabled)
  useEffect(() => setOn(r.enabled), [r.enabled])
  return (
    <li className={`mail-line rule${on ? '' : ' off'}`}>
      <label className="toggle rule-switch">
        <input
          type="checkbox"
          role="switch"
          aria-label={`Use the rule ${name}`}
          checked={on}
          onChange={(e) => {
            const enabled = e.target.checked
            setOn(enabled)
            attempt(
              mail.saveRule({ ...r, enabled }).catch((error: unknown) => {
                setOn(!enabled)
                throw error
              }),
            )
          }}
        />
        <Tick />
      </label>
      <button
        className="mail-line-main"
        data-line
        onClick={() => openDialog({ type: 'mail-rule', rule: r })}
      >
        <span className="mail-line-text">
          <span className="mail-line-top">
            <b className="truncate">{name}</b>
            {box && <BoxTag box={box} />}
          </span>
          <span className="mail-line-sub wrap">{whenLines(r.when).join(' · ')}</span>
          <span className="mail-line-sub wrap rule-then">
            → {thenLines(r, folders).join(' · ')}
          </span>
        </span>
      </button>
      <span className="mail-line-tools">
        <LineTool
          icon={ArrowUp}
          label={`Move ${name} up`}
          disabled={at === 0}
          onClick={() => onMove(at, -1)}
        />
        <LineTool
          icon={ArrowDown}
          label={`Move ${name} down`}
          disabled={at === count - 1}
          onClick={() => onMove(at, 1)}
        />
        <LineTool
          icon={Pencil}
          label={`Change ${name}`}
          onClick={() => openDialog({ type: 'mail-rule', rule: r })}
        />
        <LineTool
          icon={Trash2}
          label={`Remove ${name}`}
          onClick={() =>
            openDialog({
              type: 'confirm',
              title: `Remove the rule ${name}?`,
              text: 'New mail is left alone from now on. What the rule did before stays as it is.',
              action: 'Remove',
              danger: true,
              run: () => mail.removeRule(r.id),
            })
          }
        />
      </span>
    </li>
  )
}

function LogLine({ l }: { l: MailRuleLog }) {
  const now = useNow()
  const folders = useFolders(l.did.to ? l.mailbox_id : undefined)
  const to = folders?.find((f) => f.id === l.did.to)
  const did = [
    l.did.to && (to ? `Moved to ${folderName(to)}` : 'Moved'),
    l.did.read && 'Marked as read',
    l.did.star && 'Starred',
    l.did.notify === 'never' && 'No notification',
    l.did.notify === 'always' && 'Notification',
  ].filter(Boolean)
  const undoable = !l.undone && !l.error && (l.did.to || l.did.read || l.did.star)
  return (
    <Line
      title={l.mail.subject || 'No subject'}
      sub={
        <>
          {[personName(l.mail.from), l.rule_name, did.join(', ')].filter(Boolean).join(' · ')}
          {l.undone && ' · Undone'}
          {l.error && <span className="warn"> · {td(l.error)}</span>}
        </>
      }
      time={formatRelative(l.at, now)}
      box={l.mailbox_id}
    >
      {undoable && (
        <LineTool
          icon={Undo2}
          label={`Undo what ${l.rule_name} did`}
          onClick={() => attempt(getClient().mail.undoRules({ log: [l.n] }), 'Put back')}
        />
      )}
    </Line>
  )
}
