import type { Message } from '@/api/types'

/**
 * What a talk was about, found on this computer: the words that are used in it and hardly in the
 * other talks of the same chat. Names of people and places count most.
 */

/** Dutch and English words that say nothing about a topic, and what people type out of habit. */
const FILLER = new Set(
  (
    'aan al alle alleen allemaal als altijd ander andere anders ben bent best beter bij bijna blij daar dan dat de deze ' +
    'denk der dit doe doen doet doei dus echt een eens eentje eerst effe eigenlijk elk en enige enorm er erg even gaan gaat ' +
    'gedaan geen gehad gelijk geweest gewoon goed goede goeie graag groot haar had hadden hallo hartstikke heb hebben ' +
    'hebt heeft heel hele helemaal hem hen het hier hij hoe hoi hoor iedereen iemand iets inderdaad ja jaa jawel je jij jou ' +
    'jouw jullie kan kijk kijken klopt kom komen komt kon kunnen kunt laat laten leuk leuke lekker maak maar maken man meer ' +
    'mee meer meest men met mij mijn misschien moet moeten mooi mooie morgen naar nee neem net niet niets niks nog nooit nou ' +
    'nu of ofzo oke okee okay om omdat onder ons onze ook oja op over precies prima samen sorry snap snel soms sowieso ' +
    'steeds straks stuk super te tegen tijd toch toe toen top tot tuurlijk uit uur van vanaf vanavond vandaag veel vet vind ' +
    'vinden volgens volgende voor vraag waar waarom wat we week weer weet weg wel welk welke werd weten wie wij wil willen ' +
    'worden wordt zal ze zeg zeggen zeker zelf zie zien zij zijn zin zit zo zoals zoiets zou zouden zullen zeer dankje ' +
    'dankjewel bedankt thanks thx gisteren ochtend middag avond minuten dagen dag maandag dinsdag woensdag donderdag ' +
    'vrijdag zaterdag zondag januari februari maart april mei juni juli augustus september oktober november december ' +
    'about after again all already also always and any are ask back because been before being but can come could day did does doing ' +
    'done don dont down each else even ever every few fine for from get gets getting give going gone gonna good got great had ' +
    'has have having hello her here hey him his how into its just keep know last later let like little look looks lot made ' +
    'make many maybe mean might more most much must need never new next nice not nothing now off okay one only other our out ' +
    'over please pretty probably really right said same say see she should some something soon still sure take tell than ' +
    'thank that the their them then there these they thing things think this those though time today tomorrow tonight too ' +
    'two use very want was way week well went were what when where which while who why will with work would yeah yes yesterday ' +
    'yet you your yours http https www com'
  ).split(' '),
)
/** Small words inside a name: Noah van den Broek. */
const JOIN = '(?:van|de|den|der|het|ten|ter|von|di|la|of|the)'
const NAME = new RegExp(
  `\\p{Lu}[\\p{L}\\p{N}'-]+(?:\\s(?:${JOIN}\\s){0,2}\\p{Lu}[\\p{L}\\p{N}'-]+)*`,
  'gu',
)
const WORD = /[\p{L}\p{N}][\p{L}\p{N}'-]*/gu
const URL = /\b(?:https?:\/\/|www\.)\S+/giu

interface Term {
  /** Lower case, to count with. */
  key: string
  text: string
  weight: number
}

const known = new WeakMap<Message, Term[]>()

const habit = /^(?:(?:ha|he|hi|jo|lo|xo|oe|ah|eh){2,}\w*|\w)$/iu

/** The words of a message that can be a topic, each once. Kept, because a chat is read again often. */
export function termsOf(m: Message): Term[] {
  const cached = known.get(m)
  if (cached) return cached
  const found = new Map<string, Term>()
  const add = (text: string, weight: number): void => {
    const key = text.toLowerCase()
    if (key.length < 3 || FILLER.has(key) || habit.test(key) || /^[\d'-]+$/.test(key)) return
    const old = found.get(key)
    if (!old || old.weight < weight) found.set(key, { key, text, weight })
  }
  const text = m.deleted ? '' : m.text.replace(URL, ' ')
  const inNames = new Set<string>()
  for (const match of text.matchAll(NAME)) {
    const name = match[0]
    const starts = match.index === 0 || /[.!?\n]\s*$/.test(text.slice(0, match.index))
    // A capital at the start of a sentence means nothing, unless a second one follows.
    if (starts && !/\s/.test(name)) continue
    if (name === name.toUpperCase() && name.length > 5) continue // someone who shouts
    add(name, /\s/.test(name) ? 2.6 : 2)
    for (const part of name.split(/\s+/)) inNames.add(part.toLowerCase())
  }
  for (const [word] of text.matchAll(WORD)) {
    if (!inNames.has(word.toLowerCase())) add(word, word.length >= 7 ? 1.25 : 1)
  }
  for (const p of m.previews ?? []) if (p.title) add(p.title.slice(0, 60).trim(), 2.2)
  for (const a of m.attachments) {
    if (a.kind === 'file' && a.name) add(a.name.replace(/\.\w{1,5}$/, ''), 2.2)
  }
  const out = [...found.values()]
  known.set(m, out)
  return out
}

export interface Topic {
  /** The words that set this talk apart, best first; empty when there are none. */
  words: string[]
  /** The message that says most about them. */
  key: Message | undefined
}

/** Looks at all talks of a chat together, so that what is always said does not count. */
export function topicsOf(talks: Message[][]): Topic[] {
  const inTalks = new Map<string, number>()
  const counts = talks.map((talk) => {
    const count = new Map<string, { text: string; n: number; weight: number }>()
    for (const m of talk) {
      for (const term of termsOf(m)) {
        const c = count.get(term.key)
        if (c) {
          c.n += 1
          c.weight = Math.max(c.weight, term.weight)
        } else count.set(term.key, { text: term.text, n: 1, weight: term.weight })
      }
    }
    for (const key of count.keys()) inTalks.set(key, (inTalks.get(key) ?? 0) + 1)
    return count
  })
  return talks.map((talk, i) => {
    const scores = new Map<string, number>()
    for (const [key, c] of counts[i]!) {
      const rare = Math.log(1 + talks.length / (inTalks.get(key) ?? 1))
      scores.set(key, (1 + Math.log(c.n)) * c.weight * rare)
    }
    const best = [...scores].sort((a, b) => b[1] - a[1]).slice(0, 8)
    const top = best[0]?.[1] ?? 0
    const words: string[] = []
    for (const [key, score] of best) {
      if (words.length === 3 || score < top * 0.55) break
      const said = counts[i]!.get(key)!
      // A plain word that is said once is no topic, however rare it is.
      if (said.n === 1 && said.weight < 2) continue
      if (words.some((w) => w.toLowerCase().includes(key) || key.includes(w.toLowerCase())))
        continue
      words.push(said.text)
    }
    let key: Message | undefined
    let most = -1
    for (const m of talk) {
      if (m.deleted || !m.text.trim()) continue
      const terms = termsOf(m).reduce((sum, term) => sum + (scores.get(term.key) ?? 0), 0)
      const length = m.text.replace(URL, '').trim().length
      // Not the longest story: a full sentence, and a question says what it was about.
      const score = terms / Math.sqrt(1 + length / 120) + (/\?\s*$/.test(m.text) ? top * 0.4 : 0)
      if (length > 0 && score > most) [most, key] = [score, m]
    }
    return { words, key }
  })
}
