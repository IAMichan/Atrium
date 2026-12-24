import { readFile, stat } from 'node:fs/promises'
import { basename } from 'node:path'
import { app, type WebContents } from 'electron'
import { IPC, type SharedFiles } from '../shared/ipc'
import { Handover } from './handover'
import { sharedFrom, typeOf } from './util/shared'

/** In a development build the folder of the app itself is an argument too. */
const OPEN_WITH = process.platform === 'linux' && app.isPackaged
/** They go through memory to the page. Larger ones can be added in the chat itself. */
const MAX_SIZE = 256 * 1024 * 1024
/** macOS tells about files one by one. */
const TOGETHER_MS = 150

async function read(paths: string[]): Promise<SharedFiles> {
  try {
    const found = await Promise.all(paths.map(async (path) => ({ path, info: await stat(path) })))
    const files = found.filter(({ info }) => info.isFile())
    if (files.length === 0)
      return {
        files: [],
        problem: 'Atrium takes files, not folders. Put them in a zip file first.',
      }
    if (files.reduce((n, { info }) => n + info.size, 0) > MAX_SIZE)
      return {
        files: [],
        problem: 'This is too large to share this way. Open the chat and add it there.',
      }
    return {
      files: await Promise.all(
        files.map(async ({ path }) => ({
          name: basename(path),
          type: typeOf(path),
          data: new Uint8Array(await readFile(path)),
        })),
      ),
    }
  } catch {
    return { files: [], problem: 'Atrium could not read what you shared' }
  }
}

/**
 * Files that a person shares from another program: Send to on Windows, the share menu
 * (build/mac-share), Open with on Linux and a Mac, and the Dock. The page asks which chat they go to.
 */
export class Shared {
  private readonly page = new Handover<SharedFiles>(IPC.shared)
  private paths: string[] = []
  private timer: ReturnType<typeof setTimeout> | undefined

  constructor(private readonly showWindow: () => void) {}

  start(): void {
    this.take(sharedFrom(process.argv, OPEN_WITH))
    app.on('open-file', (event, path) => {
      event.preventDefault()
      this.take([path])
    })
  }

  /** The arguments of a second start. */
  openFrom(argv: readonly string[]): void {
    this.take(sharedFrom(argv, OPEN_WITH))
  }

  private take(paths: string[]): void {
    if (paths.length === 0) return
    this.paths.push(...paths)
    clearTimeout(this.timer)
    this.timer = setTimeout(() => void this.pass(), TOGETHER_MS)
  }

  private async pass(): Promise<void> {
    const paths = this.paths
    this.paths = []
    if (app.isReady()) this.showWindow()
    this.page.give(await read(paths))
  }

  listens(contents: WebContents): void {
    this.page.listens(contents)
  }
}
