/** T3 Code refuses a longer prompt. */
export const T3_MAX_PROMPT = 8_000
/** Windows cuts a command line at 32,767 characters, and the program and its folder count too. */
const MAX_LINK = 30_000

const ID = /^[A-Za-z0-9:_-]{1,200}$/

/**
 * The link that puts a text in the message box of T3 Code: https://github.com/pingdotgg/t3code,
 * docs/user/prompt-links.md. T3 Code never sends it by itself and asks before it replaces a draft.
 * Null when the text or the thread cannot go in a link.
 */
export function t3Link(prompt: unknown, thread: unknown): string | null {
  if (typeof prompt !== 'string' || prompt.length > T3_MAX_PROMPT) return null
  // Without a text there is only a thread to open.
  if (!prompt.trim() && thread === null) return null
  let where = 'new'
  if (thread !== null) {
    const { environment, id } = (thread ?? {}) as { environment?: unknown; id?: unknown }
    if (typeof environment !== 'string' || typeof id !== 'string') return null
    if (!ID.test(environment) || !ID.test(id)) return null
    where = `threads/${environment}/${id}`
  }
  if (!prompt.trim()) return `t3code://${where}`
  // Half of an emoji cannot be encoded.
  const link = `t3code://${where}?prompt=${encodeURIComponent(prompt.replace(/[\ud800-\udfff]/gu, '\ufffd'))}`
  return link.length > MAX_LINK ? null : link
}
