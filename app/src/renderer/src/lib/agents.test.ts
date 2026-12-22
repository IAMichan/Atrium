import { describe, expect, it } from 'vitest'
import { agentSetup } from './agents'

const windows = {
  enabled: true,
  command: 'C:\\Users\\Ann Lee\\AppData\\Roaming\\Atrium\\core\\agent\\atriumd.exe',
  args: ['mcp'],
}

describe('agentSetup', () => {
  it('quotes Windows paths and paths with spaces', () => {
    expect(agentSetup('claude', windows)).toBe(
      `claude mcp add --scope user atrium -- "${windows.command}" mcp`,
    )
    expect(
      agentSetup('codex', { ...windows, command: '/Users/a/Application Support/atriumd' }),
    ).toBe('codex mcp add atrium -- "/Users/a/Application Support/atriumd" mcp')
    expect(agentSetup('codex', { ...windows, command: '/home/a/atriumd' })).toBe(
      'codex mcp add atrium -- /home/a/atriumd mcp',
    )
  })

  it('gives valid JSON for other apps', () => {
    expect(JSON.parse(agentSetup('other', windows))).toEqual({
      mcpServers: { atrium: { command: windows.command, args: ['mcp'] } },
    })
  })

  it('starts the commands in PowerShell, also from a folder with a space', () => {
    expect(agentSetup('cli', windows)).toBe(
      '& "C:\\Users\\Ann Lee\\AppData\\Roaming\\Atrium\\core\\agent\\atriumd.exe" cli help',
    )
    expect(agentSetup('cli', { ...windows, command: '/home/a/atriumd' })).toBe(
      '/home/a/atriumd cli help',
    )
  })
})
