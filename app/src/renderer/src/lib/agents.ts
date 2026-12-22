import type { AgentAccess } from '@/api/types'

export type AgentApp = 'claude' | 'codex' | 'other' | 'cli'

const quote = (value: string): string => (/^[\w./:\\-]+$/.test(value) ? value : `"${value}"`)

/** What to paste to give an AI agent the Atrium tools, or to use them as commands. */
export function agentSetup(
  app: AgentApp,
  { command, args }: Pick<AgentAccess, 'command' | 'args'>,
): string {
  if (app === 'other') return JSON.stringify({ mcpServers: { atrium: { command, args } } }, null, 2)
  if (app === 'cli') {
    if (/^[\w.:/\\-]+$/.test(command)) return `${command} cli help`
    // PowerShell starts a program between quotes only after an &.
    return `${command.includes('\\') ? '& ' : ''}"${command}" cli help`
  }
  // Backslashes only survive every shell (PowerShell, cmd, Git Bash) between quotes.
  const program = command.includes('\\') ? `"${command}"` : quote(command)
  const line = [program, ...args].join(' ')
  return app === 'claude'
    ? `claude mcp add --scope user atrium -- ${line}`
    : `codex mcp add atrium -- ${line}`
}
