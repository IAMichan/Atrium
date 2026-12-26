/**
 * Why the core gave up: it writes "atriumd: the reason" as its last line, such as a full disk.
 * The exit code alone tells a person nothing.
 */
export function lastWords(chunk: string): string | null {
  const said = chunk
    .split(/\r?\n/)
    .filter((line) => line.startsWith('atriumd: '))
    .at(-1)
  return said ? said.slice('atriumd: '.length).trim().slice(0, 300) : null
}
