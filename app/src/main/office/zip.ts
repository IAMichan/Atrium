import { inflateRawSync } from 'node:zlib'

/** Reads a zip that is in memory, as Word and Excel files are. Knows nothing about the disk. */

const MAX_ENTRIES = 5000

export type Zip = (name: string, limit?: number) => Buffer | null

export function openZip(data: Buffer): Zip {
  const end = data.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]))
  if (end < 0 || end + 22 > data.length) throw new Error('not a zip')
  const count = Math.min(data.readUInt16LE(end + 10), MAX_ENTRIES)
  const entries = new Map<string, { method: number; size: number; offset: number }>()
  let at = data.readUInt32LE(end + 16)
  for (let i = 0; i < count && at + 46 <= data.length; i += 1) {
    if (data.readUInt32LE(at) !== 0x02014b50) break
    const nameLength = data.readUInt16LE(at + 28)
    const name = data.toString('utf8', at + 46, at + 46 + nameLength)
    entries.set(name.replace(/\\/g, '/'), {
      method: data.readUInt16LE(at + 10),
      size: data.readUInt32LE(at + 20),
      offset: data.readUInt32LE(at + 42),
    })
    at += 46 + nameLength + data.readUInt16LE(at + 30) + data.readUInt16LE(at + 32)
  }
  // The limit is what comes out, so a small file cannot unpack into gigabytes.
  return (name, limit = 24 * 1024 * 1024) => {
    const entry = entries.get(name)
    if (!entry || entry.offset + 30 > data.length) return null
    const start =
      entry.offset +
      30 +
      data.readUInt16LE(entry.offset + 26) +
      data.readUInt16LE(entry.offset + 28)
    const packed = data.subarray(start, start + entry.size)
    if (entry.method === 0) return packed.length > limit ? null : packed
    if (entry.method !== 8) return null
    return inflateRawSync(packed, { maxOutputLength: limit })
  }
}
