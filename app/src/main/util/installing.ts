/**
 * While the Windows installer replaces the app, a copy started from the shortcut is still the old
 * version: it shows the same update again and holds the files the installer has to replace. The
 * app leaves a note before it hands over to the installer; a copy that finds the note while the
 * installer runs says so and does not start.
 */

export const NOTE_FILE = 'update-installing.json'
/** An install that takes longer than this went wrong; the note no longer counts. */
export const NOTE_FOR_MS = 15 * 60 * 1000

export interface InstallingNote {
  /** The version being installed. */
  version: string
  /** File name of the installer, as it shows in the list of processes. */
  installer: string
  at: number
}

export function readNote(text: string): InstallingNote | null {
  try {
    const note = JSON.parse(text) as Partial<InstallingNote>
    if (
      typeof note.version !== 'string' ||
      typeof note.at !== 'number' ||
      typeof note.installer !== 'string' ||
      // It ends up in a command line.
      !/^[\w.-]+\.exe$/i.test(note.installer)
    ) {
      return null
    }
    return { version: note.version, installer: note.installer, at: note.at }
  } catch {
    return null
  }
}

/**
 * Whether this copy should wait for the installer. False also means the note is done with: the
 * new version runs, the install is too old or the installer is gone.
 */
export function installerBusy(
  note: InstallingNote | null,
  current: string,
  now: number,
  running: (installer: string) => boolean,
): boolean {
  if (!note || note.version === current) return false
  if (now - note.at > NOTE_FOR_MS || now < note.at) return false
  return running(note.installer)
}

/** Whether tasklist (CSV, no header) lists a process with this exact name. */
export function listsProcess(output: string, name: string): boolean {
  const start = `"${name.toLowerCase()}"`
  return output.split(/\r?\n/).some((line) => line.toLowerCase().startsWith(start))
}
