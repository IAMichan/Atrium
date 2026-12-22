/** An appointment as a calendar file (RFC 5545). */
const HOUR = 3_600_000

const stamp = (at: number): string => new Date(at).toISOString().replace(/[-:]|\.\d{3}/g, '')

const text = (value: string): string =>
  value
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, '')
    .replace(/[\\;,]/g, '\\$&')
    .replace(/\n/g, '\\n')

/** Lines are at most 75 bytes; the next piece starts with a space. */
function fold(line: string): string {
  const out: string[] = []
  let piece = ''
  let size = 0
  for (const c of line) {
    const bytes = Buffer.byteLength(c)
    if (size + bytes > 74) {
      out.push(piece)
      piece = ''
      size = 0
    }
    piece += c
    size += bytes
  }
  return [...out, piece].join('\r\n ')
}

export function calendarFile(
  event: { title: string; notes: string; start: number },
  uid: string,
  now: number,
): string {
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Atrium//Atrium//EN',
    'BEGIN:VEVENT',
    `UID:${uid}`,
    `DTSTAMP:${stamp(now)}`,
    `DTSTART:${stamp(event.start)}`,
    `DTEND:${stamp(event.start + HOUR)}`,
    fold(`SUMMARY:${text(event.title)}`),
    fold(`DESCRIPTION:${text(event.notes)}`),
    'END:VEVENT',
    'END:VCALENDAR',
    '',
  ].join('\r\n')
}
