/** Finds the files when another program hands them to Atrium. Pure. */
import { extname, isAbsolute } from 'node:path'
import { fileURLToPath } from 'node:url'

/** The shortcut in the Send to menu of Windows starts Atrium with this (build/installer.nsh). */
const FLAG = '--share'

/** Some desktops of Linux give the address of a file (file:///home/...), others its path. */
function pathOf(arg: string): string {
  if (!/^file:/i.test(arg)) return arg
  try {
    return fileURLToPath(arg)
  } catch {
    return '' // on another computer
  }
}

/**
 * Chromium moves switches to the front of the arguments of a second start, so the files are all
 * that is not a switch, and not only what stands after the flag.
 * With `openWith` it needs no flag: Open with on Linux starts a program with only the files.
 */
export const sharedFrom = (argv: readonly string[], openWith = false): string[] =>
  openWith || argv.includes(FLAG)
    ? argv
        .slice(1)
        .filter((arg) => !arg.startsWith('-'))
        .map(pathOf)
        .filter((path) => isAbsolute(path))
    : []

const TYPES: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif',
  bmp: 'image/bmp',
  heic: 'image/heic',
  tif: 'image/tiff',
  tiff: 'image/tiff',
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  mov: 'video/quicktime',
  webm: 'video/webm',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  ogg: 'audio/ogg',
  wav: 'audio/wav',
  pdf: 'application/pdf',
  txt: 'text/plain',
  zip: 'application/zip',
}

/** What the message field needs to know: whether it is a picture, a video or something else. */
export const typeOf = (path: string): string =>
  TYPES[extname(path).slice(1).toLowerCase()] ?? 'application/octet-stream'
