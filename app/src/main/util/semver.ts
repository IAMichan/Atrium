interface Version {
  core: [number, number, number]
  pre: string[]
}

export function parseVersion(input: string): Version | null {
  const match = /^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/.exec(
    input.trim(),
  )
  if (!match) return null
  return {
    core: [Number(match[1]), Number(match[2] ?? 0), Number(match[3] ?? 0)],
    pre: match[4] ? match[4].split('.') : [],
  }
}

function comparePre(a: string[], b: string[]): number {
  // A release is newer than its own pre-releases.
  if (!a.length || !b.length) return a.length === b.length ? 0 : a.length ? -1 : 1
  for (let i = 0; i < Math.max(a.length, b.length); i += 1) {
    const x = a[i]
    const y = b[i]
    if (x === undefined) return -1
    if (y === undefined) return 1
    const nx = /^\d+$/.test(x)
    const ny = /^\d+$/.test(y)
    if (nx && ny && Number(x) !== Number(y)) return Number(x) < Number(y) ? -1 : 1
    if (nx !== ny) return nx ? -1 : 1
    if (!nx && !ny && x !== y) return x < y ? -1 : 1
  }
  return 0
}

/** Negative when a < b, positive when a > b, null when either is not a version. */
export function compareVersions(a: string, b: string): number | null {
  const x = parseVersion(a)
  const y = parseVersion(b)
  if (!x || !y) return null
  for (let i = 0; i < 3; i += 1) {
    const diff = (x.core[i] ?? 0) - (y.core[i] ?? 0)
    if (diff) return diff
  }
  return comparePre(x.pre, y.pre)
}

/** Whether this is a pre-release, such as 0.2.0-beta.1. */
export function isBeta(version: string): boolean {
  return !!parseVersion(version)?.pre.length
}

export function isNewer(candidate: string, current: string): boolean {
  const result = compareVersions(candidate, current)
  return result !== null && result > 0
}
