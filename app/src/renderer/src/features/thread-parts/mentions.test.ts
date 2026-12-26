import { expect, it } from 'vitest'
import { keepMentions, mentionsIn, mentionsOfDraft } from './mentions'

const jan = { person_id: 'p1', name: 'Jan' }
const noor = { person_id: 'p2', name: 'Noor' }

it('knows who a draft mentions when its chat opens again', () => {
  keepMentions('chat:g1', [jan, noor])
  keepMentions('chat:g1', []) // the field is empty after sending, and Undo can bring it back
  expect(mentionsOfDraft('chat:g1', 'Hi @Jan, are you there?')).toEqual([jan])
  expect(mentionsOfDraft('chat:g1', '')).toEqual([])
  expect(mentionsOfDraft('chat:g2', 'Hi @Jan')).toEqual([])
})

it('leaves out who is no longer in the text', () => {
  expect(mentionsIn('For @Noor', [jan, noor])).toEqual([noor])
})
