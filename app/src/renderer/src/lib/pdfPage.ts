import {
  getDocument,
  GlobalWorkerOptions,
  PDFDataRangeTransport,
} from 'pdfjs-dist/legacy/build/pdf.mjs'
import PdfWorker from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?worker'
import { isWebVersion } from './web'

/** Draws the first page of a PDF. In a file of its own: the reader is large and few chats need it. */

const PIECE = 256 * 1024
/** The most that one request asks: the service worker of the browser version gives no more at once. */
const MOST_AT_ONCE = 1024 * 1024
/** Only the parts that the first page needs are read. In the browser they come over the internet. */
const MOST = (isWebVersion ? 8 : 64) * 1024 * 1024
const PATIENCE = 30_000
const WIDTH = 900
/** Of a receipt or drawing that is very tall only the top is drawn. */
const TALLEST = 1.5

/** One at a time, however many PDFs a chat has. */
let last: Promise<unknown> = Promise.resolve()

export function firstPage(url: string): Promise<Blob> {
  const page = last.then(() => draw(url))
  last = page.catch(() => undefined)
  return page
}

/** The start of a file and its size. An answer without ranges is the whole file. */
async function start(url: string, signal: AbortSignal): Promise<[Uint8Array, number]> {
  const response = await fetch(url, { headers: { Range: `bytes=0-${PIECE - 1}` }, signal })
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  if (Number(response.headers.get('content-length')) > MOST) throw new Error('Too large')
  const data = new Uint8Array(await response.arrayBuffer())
  const size = /\/(\d+)$/.exec(response.headers.get('content-range') ?? '')?.[1]
  return [data, response.status === 206 && size ? Number(size) : data.length]
}

class Pieces extends PDFDataRangeTransport {
  left = MOST

  constructor(
    private url: string,
    private signal: AbortSignal,
    private fail: (error: unknown) => void,
    size: number,
    head: Uint8Array,
  ) {
    super(size, head)
  }

  override requestDataRange(begin: number, end: number): void {
    this.read(begin, end).catch(this.fail)
  }

  private async read(begin: number, end: number): Promise<void> {
    this.left -= end - begin
    if (this.left < 0) throw new Error('Too large')
    const data = new Uint8Array(end - begin)
    for (let at = begin; at < end; at += MOST_AT_ONCE) {
      const to = Math.min(end, at + MOST_AT_ONCE)
      const response = await fetch(this.url, {
        headers: { Range: `bytes=${at}-${to - 1}` },
        signal: this.signal,
      })
      if (response.status !== 206) throw new Error(`HTTP ${response.status}`)
      const part = new Uint8Array(await response.arrayBuffer())
      if (part.length !== to - at) throw new Error('A piece is missing')
      data.set(part, at - begin)
    }
    this.onDataRange(begin, data)
  }
}

async function draw(url: string): Promise<Blob> {
  const stop = new AbortController()
  let fail: (error: unknown) => void = () => undefined
  const failed = new Promise<never>((_, reject) => (fail = reject))
  failed.catch(() => undefined)
  const timer = setTimeout(() => fail(new Error('This takes too long')), PATIENCE)
  let close: (() => Promise<void>) | undefined
  try {
    const work = async (): Promise<Blob> => {
      const [head, size] = await start(url, stop.signal)
      GlobalWorkerOptions.workerPort ??= new PdfWorker()
      const task = getDocument({
        ...(head.length >= size
          ? { data: head }
          : { range: new Pieces(url, stop.signal, fail, size, head) }),
        rangeChunkSize: PIECE,
        disableAutoFetch: true,
        disableStream: true,
        // The page may not run WebAssembly, and gets by without it.
        useWasm: false,
        verbosity: 0,
      })
      close = () => task.destroy()
      task.onPassword = () => fail(new Error('This file has a password'))
      const page = await (await task.promise).getPage(1)
      const viewport = page.getViewport({ scale: WIDTH / page.getViewport({ scale: 1 }).width })
      const canvas = document.createElement('canvas')
      canvas.width = WIDTH
      canvas.height = Math.max(1, Math.round(Math.min(viewport.height, WIDTH * TALLEST)))
      await page.render({ canvas, viewport }).promise
      const jpeg = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', 0.8))
      if (!jpeg) throw new Error('Nothing was drawn')
      return jpeg
    }
    return await Promise.race([work(), failed])
  } finally {
    clearTimeout(timer)
    stop.abort()
    await close?.().catch(() => undefined)
  }
}
