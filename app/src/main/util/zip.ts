import { inflateRawSync } from 'node:zlib'
import { openZip, type Zip } from '../../shared/office/zip'

/** Everything that comes out of one file together, also when it is the same part again. */
const MAX_ALL = 160 * 1024 * 1024

export function readZip(data: Uint8Array): Zip {
  let left = MAX_ALL
  return openZip(data, (packed, limit) => {
    if (left <= 0) throw new Error('This file is too large to show here.')
    const out = inflateRawSync(packed, { maxOutputLength: Math.min(limit, left) })
    left -= out.length
    return out
  })
}
