import { documentPage } from '../../shared/office/page'
import { readZip } from '../util/zip'
import type { OfficeReply, OfficeRequest } from './render'

/** Reads one document that somebody sent, in a process that knows nothing and is stopped after it. */
process.parentPort.once('message', ({ data }: { data: OfficeRequest }) => {
  let reply: OfficeReply
  try {
    reply = { html: documentPage(data.kind, data.data, data.name, data.locale, readZip) }
  } catch (error) {
    reply = { error: error instanceof Error ? error.message : String(error) }
  }
  process.parentPort.postMessage(reply)
})
