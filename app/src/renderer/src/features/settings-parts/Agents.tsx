import { Check, Copy } from 'lucide-react'
import { useEffect, useState } from 'react'
import { getClient } from '@/api/session'
import type { AgentAccess, MailLevel } from '@/api/types'
import { agentSetup, type AgentApp } from '@/lib/agents'
import { Group, Problem, Row, Segmented, Switch } from './kit'

const APPS: { value: AgentApp; label: string }[] = [
  { value: 'claude', label: 'Claude Code' },
  { value: 'codex', label: 'Codex' },
  { value: 'other', label: 'Other' },
]

const LEVELS: { value: MailLevel; label: string }[] = [
  { value: 'off', label: 'Nothing' },
  { value: 'read', label: 'Read only' },
  { value: 'ask', label: 'Ask me' },
  { value: 'full', label: 'Everything' },
]

const LEVEL_TEXT: Record<MailLevel, string> = {
  off: 'Agents see which mailboxes you have, but no mail.',
  read: 'Agents can list, search and read your mail. They change nothing.',
  ask: 'Agents can also archive, delete and make drafts. Before a mail goes out, Atrium shows it to you and asks.',
  full: 'Agents can do all of that and send mail in your name without asking, at most 30 an hour. A mail that was sent cannot be taken back.',
}

/** The switch for AI agents, and what to paste to connect one. */
export function AgentSettings() {
  const [access, setAccess] = useState<AgentAccess | null>(null)
  const [app, setApp] = useState<AgentApp>('claude')
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    getClient()
      .agentAccess()
      .then(setAccess)
      .catch(() => setError('Could not read this setting.'))
  }, [])

  const change = async (next: { enabled?: boolean; mail?: MailLevel }): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      setAccess(await getClient().setAgentAccess(next))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'That did not work. Try again.')
    }
    setBusy(false)
  }

  const setup = access?.enabled ? agentSetup(app, access) : ''
  const copy = (): void => {
    navigator.clipboard.writeText(setup).then(
      () => {
        setCopied(true)
        setTimeout(() => setCopied(false), 2000)
      },
      () => setError('Could not copy. Select the text and copy it by hand.'),
    )
  }

  return (
    <Group title="AI agents">
      <Switch
        id="agents"
        title="Let AI agents manage accounts"
        hint="An agent on this computer can see your accounts, rename and reconnect them, and ask to add or remove one. You always sign in and confirm here. It cannot read or send your chats."
        checked={access?.enabled ?? false}
        disabled={!access || busy}
        onChange={(v) => void change({ enabled: v })}
      />
      {access?.enabled && access.mail && (
        <Row
          id="agents-mail"
          title="What agents may do with your mail"
          hint={
            <>
              {LEVEL_TEXT[access.mail]}
              {access.mail !== 'off' && (
                <span className="agent-warning">
                  What an agent reads goes to the company behind its model. A mail can also hold
                  text that tries to mislead an agent, so only allow what you need.
                </span>
              )}
            </>
          }
          stacked
        >
          <Segmented
            label="What agents may do with your mail"
            value={access.mail}
            options={LEVELS}
            onChange={(mail) => {
              if (!busy) void change({ mail })
            }}
          />
        </Row>
      )}
      {setup && (
        <Row
          title="Connect your agent"
          hint={
            app === 'other'
              ? 'Add this to the MCP settings of your agent. Then ask it: “Add my WhatsApp to Atrium”.'
              : 'Run this once in a terminal. Then ask your agent: “Add my WhatsApp to Atrium”.'
          }
          stacked
        >
          <Segmented
            label="Agent"
            value={app}
            options={APPS}
            onChange={(v) => {
              setApp(v)
              setCopied(false)
            }}
          />
          <pre className="agent-setup" tabIndex={0} aria-label="Setup for your agent">
            {setup}
          </pre>
          <div className="secret">
            <button type="button" className="btn" onClick={copy}>
              {copied ? <Check size={14} /> : <Copy size={14} />} {copied ? 'Copied' : 'Copy'}
            </button>
          </div>
        </Row>
      )}
      {error && (
        <div className="srow">
          <Problem text={error} />
        </div>
      )}
    </Group>
  )
}
