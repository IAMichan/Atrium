import { join } from 'node:path'
import { utilityProcess } from 'electron'
import type { Kind } from '../../shared/office/page'
import { locale } from '../lang'

export interface OfficeRequest {
  kind: Kind
  data: Uint8Array
  name: string
  locale: string
}
export type OfficeReply = { html: string } | { error: string }

/** A large workbook takes a few seconds. A file that is made to take forever gets no more than this. */
const PATIENCE_MS = 20_000
const MEMORY_MB = 1536

/**
 * Makes a page of a document. It comes from somebody else, so it is read in a process of its own: a
 * file that hangs or eats memory takes that process down and not Atrium.
 */
export function renderDocument(kind: Kind, data: Uint8Array, name: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const worker = utilityProcess.fork(join(__dirname, 'office.js'), [], {
      serviceName: 'Atrium documents',
      execArgv: [`--max-old-space-size=${MEMORY_MB}`],
    })
    const fail = (why: string): void => {
      clearTimeout(timer)
      worker.kill()
      reject(new Error(why))
    }
    const timer = setTimeout(() => fail('Atrium cannot show this file.'), PATIENCE_MS)
    worker.once('exit', () => fail('Atrium cannot show this file.'))
    worker.once('message', (reply: OfficeReply) => {
      if ('error' in reply) return fail(reply.error)
      clearTimeout(timer)
      resolve(reply.html)
      worker.kill()
    })
    const request: OfficeRequest = { kind, data, name, locale: locale() }
    worker.postMessage(request)
  })
}
