import type { AgentAccess } from '@/api/types'

export type AgentApp = 'claude' | 'codex' | 'other'

const quote = (value: string): string => (/^[\w./:\\-]+$/.test(value) ? value : `"${value}"`)

/** What to paste to give an AI agent the Atrium tools. */
export function agentSetup(app: AgentApp, { command, args }: AgentAccess): string {
  if (app === 'other') return JSON.stringify({ mcpServers: { atrium: { command, args } } }, null, 2)
  // Backslashes only survive every shell (PowerShell, cmd, Git Bash) between quotes.
  const program = command.includes('\\') ? `"${command}"` : quote(command)
  const line = [program, ...args].join(' ')
  return app === 'claude'
    ? `claude mcp add --scope user atrium -- ${line}`
    : `codex mcp add atrium -- ${line}`
}
