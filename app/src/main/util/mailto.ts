/** Finds the address when another program opens Atrium for a mailto: link. Pure. */
const MAX = 16_000

export function isMailto(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > MAX || !/^mailto:/i.test(value)) return false
  // eslint-disable-next-line no-control-regex
  return !/[\u0000-\u001f\u007f]/.test(value) && URL.canParse(value)
}

export const mailtoFrom = (argv: readonly string[]): string | null =>
  argv.slice(1).find(isMailto) ?? null
