import { useEffect, useState } from 'react'
import { getClient } from '@/api/session'
import type { MailAddress, MailTemplate } from '@/api/mail'
import { uiLanguage } from '@/lib/i18n'
import { useStore } from '@/store'
import { insertText } from '../thread-parts/typing'
import { errorMessage } from '../dialogs/kit'

/** The templates, read when the composer opens and after one was saved. */
export function useTemplates(): MailTemplate[] {
  const version = useStore((s) => s.mail.version)
  const [list, setList] = useState<MailTemplate[]>([])
  useEffect(() => {
    let live = true
    getClient()
      .mail.templates()
      .then(
        (l) => live && setList(l),
        () => undefined,
      )
    return () => {
      live = false
    }
  }, [version])
  return list
}

/** Something that has no event of its own changed; pages and menus read it again. */
export const mailTextsChanged = (): void =>
  useStore.setState((s) => ({ mail: { ...s.mail, version: s.mail.version + 1 } }))

/** "/name" at the start of a line, right before the caret. */
export function slashAt(text: string, caret: number): { from: number; query: string } | null {
  const m = /(?:^|\n)\/([^\s/][^\n/]{0,30})?$/.exec(text.slice(0, caret))
  if (!m) return null
  const query = m[1] ?? ''
  return { from: caret - query.length - 1, query }
}

/** Fills in the fields of a template and puts it in the text. Gives the subject to use. */
export async function insertTemplate(
  template: MailTemplate,
  into: { el: HTMLTextAreaElement; from: number; to: number },
  mail: { mailboxId: string; to: MailAddress[] },
): Promise<string> {
  const { showToast } = useStore.getState()
  try {
    const filled = await getClient().mail.fillTemplate(template.id, {
      mailbox_id: mail.mailboxId || undefined,
      to: mail.to,
      lang: uiLanguage,
    })
    insertText(into.el, filled.text, into.from, into.to)
    // What nobody knows is selected, ready to be typed over.
    const gap = /\{[^{}\n]+\}/.exec(filled.text)
    if (filled.missing?.length && gap) {
      const at = into.from + gap.index
      into.el.setSelectionRange(at, at + gap[0].length)
      showToast(`Fill in ${gap[0]} yourself`)
    }
    return filled.subject
  } catch (error) {
    showToast(errorMessage(error, 'Could not use this template'), { tone: 'error' })
    return ''
  }
}
