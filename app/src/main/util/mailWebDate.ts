/**
 * Reads the time of a mail as a web mailbox writes it: "Tue 12/22/2026 10:33 AM", "di 22-12-2026
 * 10:33", "22 dec 2026, 10:33", "Yesterday 10:33", "10:33". Pure, no electron imports.
 */

/** The first letters of the months that differ between languages; each list is one month. */
const MONTHS = [
  ['jan', 'ene', 'gen'],
  ['feb', 'fév', 'fev'],
  ['mar', 'maa', 'mrt', 'mär', 'mrz'],
  ['apr', 'avr', 'abr'],
  ['may', 'mei', 'mai', 'mag', 'maj'],
  ['jun', 'juin', 'giu'],
  ['jul', 'juil', 'lug'],
  ['aug', 'aoû', 'ago'],
  ['sep', 'set'],
  ['oct', 'okt', 'ott', 'out'],
  ['nov'],
  ['dec', 'dez', 'déc', 'dic'],
]

const DAYS = [
  ['sun', 'zo', 'so', 'dim', 'dom'],
  ['mon', 'ma', 'mo', 'lun', 'seg'],
  ['tue', 'di', 'die', 'mar', 'ter'],
  ['wed', 'wo', 'mi', 'mer', 'mié', 'qua'],
  ['thu', 'do', 'jeu', 'jue', 'gio', 'qui'],
  ['fri', 'vr', 'fr', 'ven', 'vie', 'sex'],
  ['sat', 'za', 'sa', 'sam', 'sáb', 'sab'],
]

const YESTERDAY = /\b(yesterday|gisteren|gestern|hier|ayer|ieri|ontem)\b/i

const DAY_MS = 86_400_000

function monthOf(word: string): number {
  const text = word.toLowerCase()
  // The longest match: "juil" is July, "juin" June.
  let best = -1
  let size = 0
  MONTHS.forEach((names, month) => {
    for (const name of names)
      if (text.startsWith(name) && name.length > size) [best, size] = [month, name.length]
  })
  return best
}

function dayOf(text: string, lang: string): number {
  const word = /^\p{L}+/u.exec(text)?.[0].toLowerCase()
  if (!word) return -1
  // "ma" is Monday in Dutch and "mar" Tuesday in French, so only whole short names count.
  const own = lang.slice(0, 2)
  const order = own === 'nl' ? 1 : own === 'de' ? 2 : 0
  const exact = DAYS.findIndex((names) => names[order] === word)
  return exact >= 0 ? exact : DAYS.findIndex((names) => names.includes(word))
}

/** Milliseconds, or 0 when it is not clear. The language decides between 12/1 and 1/12. */
export function parseMailDate(raw: string, lang: string, now: number): number {
  const text = raw.replace(/[\u200e\u200f\u202f\u00a0]/g, ' ').trim()
  const today = new Date(now)
  const clock = /\b(\d{1,2})[:.](\d{2})(?::\d{2})?(?!\d)\s*([ap])?\.?(?:m\b)?/i.exec(
    // A date with dots, "22.12.2026", is no time.
    text.replace(/\b\d{1,2}\.\d{1,2}\.(\d{2,4})?/g, (d) => ' '.repeat(d.length)),
  )
  let hour = clock ? Number(clock[1]) : 0
  const minute = clock ? Number(clock[2]) : 0
  const half = clock?.[3]?.toLowerCase()
  if (half) hour = (hour % 12) + (half === 'p' ? 12 : 0)
  if (hour > 23 || minute > 59) return 0

  const at = (year: number, month: number, day: number): number => {
    const date = new Date(year, month, day, hour, minute)
    if (date.getMonth() !== month || date.getDate() !== day) return 0
    // Mail of tomorrow does not exist; a time zone can make it an hour or so.
    return date.getTime() > now + DAY_MS ? 0 : date.getTime()
  }
  /** Without a year it is the last time that it was that day. */
  const latest = (month: number, day: number): number =>
    at(today.getFullYear(), month, day) || at(today.getFullYear() - 1, month, day)
  const full = (year: string): number => Number(year) + (year.length === 2 ? 2000 : 0)

  const iso = /\b(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})\b/.exec(text)
  if (iso) return at(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]))
  const numbers = /\b(\d{1,2})([-/.])(\d{1,2})(?:\2(\d{4}|\d{2})\b)?(?!:)/.exec(
    clock ? text.replace(clock[0], ' '.repeat(clock[0].length)) : text,
  )
  if (numbers) {
    const [a, b] = [Number(numbers[1]), Number(numbers[3])]
    // Only American English puts the month first; more than 12 can only be a day.
    const monthFirst = b > 12 || (a <= 12 && (/^en-us\b/i.test(lang) || lang === 'en'))
    const [month, day] = monthFirst ? [a - 1, b] : [b - 1, a]
    if (month < 0 || month > 11) return 0
    return numbers[4] ? at(full(numbers[4]), month, day) : latest(month, day)
  }
  const named =
    /\b(\d{1,2})\.?\s+(?:de\s+)?(\p{L}{3,})\.?(?:\s+(?:de\s+)?(\d{4}))?/u.exec(text) ??
    /(?<month>\p{L}{3,})\.?\s+(?<day>\d{1,2})\b(?!:)(?:,?\s+(?<year>\d{4}))?/u.exec(text)
  if (named) {
    const { month: word = named[2], day = named[1], year = named[3] } = named.groups ?? {}
    const month = monthOf(word ?? '')
    if (month >= 0) return year ? at(Number(year), month, Number(day)) : latest(month, Number(day))
  }
  if (!clock) return 0
  const back = (days: number): number =>
    at(today.getFullYear(), today.getMonth(), today.getDate() - days) ||
    // The first days of a month: the day before is in another one.
    new Date(today.getFullYear(), today.getMonth(), today.getDate() - days, hour, minute).getTime()
  if (YESTERDAY.test(text)) return back(1)
  const day = dayOf(text, lang)
  if (day >= 0) return back((today.getDay() - day + 7) % 7)
  return /^\D{0,3}\d/.test(text) ? back(0) : 0
}
