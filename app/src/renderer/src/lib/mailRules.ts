import type { MailFolder, MailMessage, MailRule, MailRuleWhen, NewMailRule } from '@/api/mail'
import { folderName, personName } from './mail'

export const emptyRule = (): NewMailRule => ({ name: '', enabled: true, when: {}, then: {} })

/** "shop, web store" as a list of words. A comma or a new line separates them. */
export const wordsOf = (text: string): string[] => [
  ...new Set(
    text
      .split(/[,;\n]/)
      .map((w) => w.trim())
      .filter(Boolean),
  ),
]

export const hasCondition = (w: MailRuleWhen): boolean =>
  [w.from, w.to, w.subject, w.text].some((l) => !!l?.length) ||
  w.has_files !== undefined ||
  w.list !== undefined

export const hasAction = (r: Pick<MailRule, 'then' | 'stop'>): boolean =>
  !!(r.then.move || r.then.folder_id || r.then.read || r.then.star || r.then.notify || r.stop)

const either = (words: string[]): string =>
  words.length < 2
    ? `“${words[0] ?? ''}”`
    : `${words
        .slice(0, -1)
        .map((w) => `“${w}”`)
        .join(', ')} or “${words.at(-1) ?? ''}”`

/** What a rule looks at, one line for each condition. */
export function whenLines(w: MailRuleWhen): string[] {
  const out: string[] = []
  if (w.from?.length) out.push(`The sender has ${either(w.from)}`)
  if (w.to?.length) out.push(`It is sent to ${either(w.to)}`)
  if (w.subject?.length) out.push(`The subject has ${either(w.subject)}`)
  if (w.text?.length) out.push(`The text has ${either(w.text)}`)
  if (w.has_files !== undefined) out.push(w.has_files ? 'It has files' : 'It has no files')
  if (w.list !== undefined) out.push(w.list ? 'It is a newsletter' : 'It is not a newsletter')
  return out
}

/** What a rule does, one line for each thing. */
export function thenLines(
  r: Pick<MailRule, 'then' | 'stop'>,
  folders: readonly MailFolder[] = [],
): string[] {
  const { then: t } = r
  const out: string[] = []
  const folder = folders.find((f) => f.id === t.folder_id)
  if (t.folder_id) out.push(folder ? `Move to ${folderName(folder)}` : 'Move to a folder')
  else if (t.move === 'archive') out.push('Archive')
  else if (t.move === 'trash') out.push('Move to the trash')
  if (t.read) out.push('Mark as read')
  if (t.star) out.push('Add a star')
  if (t.notify === 'never') out.push('No notification')
  if (t.notify === 'always') out.push('Always a notification')
  if (r.stop) out.push('Leave out the rules after it')
  return out
}

/** A start for a rule about mail like this one. The person sees and changes it first. */
export function ruleFrom(m: MailMessage): NewMailRule {
  return {
    name: personName(m.from).slice(0, 60),
    enabled: true,
    when: { from: [m.from.email] },
    then: m.list ? { move: 'archive', notify: 'never' } : {},
  }
}
