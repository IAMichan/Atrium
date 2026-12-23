const plain = (text: string): string => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

/** The people whose name has every word of the query, whatever the accents: "jose" finds José. */
export function matchPeople<T extends { name: string }>(people: T[], query: string): T[] {
  const words = plain(query).split(/\s+/).filter(Boolean)
  if (words.length === 0) return people
  return people.filter((p) => {
    const name = plain(p.name)
    return words.every((w) => name.includes(w))
  })
}

/** The first names for a label that is read aloud: nobody wants to hear two thousand of them. */
export function firstNames(names: string[], max = 10): string {
  const shown = names.slice(0, max).join(', ')
  return names.length > max ? `${shown} +${names.length - max}` : shown
}
