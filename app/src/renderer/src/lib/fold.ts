/** A message longer than this is shown folded, with a button for the rest. */
const MAX_CHARS = 1200
const MAX_LINES = 18

export function isLong(text: string): boolean {
  if (text.length > MAX_CHARS) return true
  let lines = 1
  for (let at = text.indexOf('\n'); at >= 0; at = text.indexOf('\n', at + 1)) lines += 1
  return lines > MAX_LINES
}
