import { describe, expect, it } from 'vitest'
import { NOTE_FOR_MS, installerBusy, listsProcess, readNote } from './installing'

const note = { version: '0.1.0-beta.7', installer: 'Atrium-win-x64.exe', at: 1_000 }
const running = (): boolean => true

describe('installing', () => {
  it('reads only a complete note with a plain file name', () => {
    expect(readNote(JSON.stringify(note))).toEqual(note)
    expect(readNote('nonsense')).toBeNull()
    expect(readNote(JSON.stringify({ ...note, installer: 'x.exe" & calc' }))).toBeNull()
    expect(readNote(JSON.stringify({ ...note, at: 'now' }))).toBeNull()
  })

  it('waits while the installer of another version runs', () => {
    expect(installerBusy(note, '0.1.0-beta.6', 2_000, running)).toBe(true)
  })

  it('does not wait in the new version, without the installer or after long', () => {
    expect(installerBusy(note, '0.1.0-beta.7', 2_000, running)).toBe(false)
    expect(installerBusy(note, '0.1.0-beta.6', 2_000, () => false)).toBe(false)
    expect(installerBusy(note, '0.1.0-beta.6', note.at + NOTE_FOR_MS + 1, running)).toBe(false)
    expect(installerBusy(null, '0.1.0-beta.6', 2_000, running)).toBe(false)
  })

  it('finds a process in the list of tasklist by its exact name', () => {
    const output = '"Atrium-win-x64.exe","28560","Console","1","9.876 K"\r\n'
    expect(listsProcess(output, 'Atrium-win-x64.exe')).toBe(true)
    expect(listsProcess(output, 'Atrium.exe')).toBe(false)
    expect(
      listsProcess(
        'INFO: No tasks are running which match the specified criteria.',
        'Atrium-win-x64.exe',
      ),
    ).toBe(false)
  })
})
