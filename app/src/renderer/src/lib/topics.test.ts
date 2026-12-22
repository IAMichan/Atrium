import { describe, expect, it } from 'vitest'
import { message } from '@/testing/fixtures'
import { termsOf, topicsOf } from './topics'

const say = (id: string, text: string) => message(id, { text })

describe('topics', () => {
  it('finds names whole and leaves habits, links and shouting out', () => {
    const words = termsOf(
      say('1', 'Hahaha ja, vraag even aan Noah van den Broek https://dev.example.com/x'),
    ).map((t) => t.text)
    expect(words).toEqual(['Noah van den Broek'])
  })
  it('names each talk by what sets it apart', () => {
    const [house, trip] = topicsOf([
      [
        say('a', 'Hoe is het appartement?'),
        say('b', 'Het appartement is klein maar mooi'),
        say('c', 'ok'),
      ],
      [say('d', 'Zullen we naar Bastogne gaan'), say('e', 'Bastogne lijkt me top'), say('f', 'ok')],
    ])
    expect(house!.words[0]).toBe('appartement')
    expect(trip!.words[0]).toBe('Bastogne')
    expect(house!.key?.id).toBe('a')
  })
  it('does not take a word that is said once for a topic', () => {
    const talk = [say('a', 'Packing my swimming stuff'), say('b', 'bring some coffee')]
    expect(topicsOf([talk])[0]!.words).toEqual([])
  })
  it('has no topic for small talk', () => {
    expect(topicsOf([[say('a', 'ok'), say('b', 'haha ja')]])[0]).toMatchObject({ words: [] })
  })
})
