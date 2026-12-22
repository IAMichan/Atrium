import { isNewer, parseVersion } from './semver'

interface Release {
  tag_name?: unknown
  html_url?: unknown
  draft?: unknown
  assets?: unknown
}

export interface PickedRelease {
  version: string
  tag: string
  /** The page of the release, always in our own repository. */
  url: string
  /** File names of the release with their size in bytes; null when the answer did not list them. */
  assets: Map<string, number> | null
}

/** Who wants betas looks through the list; the "latest release" of GitHub never is one. */
export function releasesPath(betas: boolean): string {
  return betas ? '/releases?per_page=10' : '/releases/latest'
}

function assetSizes(value: unknown): Map<string, number> | null {
  if (!Array.isArray(value)) return null
  const sizes = new Map<string, number>()
  for (const item of value) {
    const asset = (item ?? {}) as { name?: unknown; size?: unknown }
    if (typeof asset.name === 'string' && typeof asset.size === 'number') {
      sizes.set(asset.name, asset.size)
    }
  }
  return sizes
}

/**
 * The newest release in GitHub's answer (one release or a list) that is newer than `current`, so
 * never a downgrade. Betas only count for someone who wants them.
 */
export function pickUpdate(
  answer: unknown,
  current: string,
  repoUrl: string,
  betas: boolean,
): PickedRelease | null {
  let best: PickedRelease | null = null
  for (const item of Array.isArray(answer) ? answer : [answer]) {
    const release = (item ?? {}) as Release
    const tag = release.tag_name
    if (release.draft === true || typeof tag !== 'string') continue
    // Only ever point at our own repository, whatever the answer says.
    if (typeof release.html_url === 'string' && !release.html_url.startsWith(`${repoUrl}/`)) {
      continue
    }
    const version = tag.replace(/^v/, '')
    // The tag ends up in addresses and file checks: nothing but a plain version.
    const parsed = /^[0-9A-Za-z.+-]+$/.test(version) ? parseVersion(version) : null
    if (!parsed || (parsed.pre.length && !betas)) continue
    if (isNewer(version, best?.version ?? current)) {
      best = {
        version,
        tag,
        url: `${repoUrl}/releases/tag/${encodeURIComponent(tag)}`,
        assets: assetSizes(release.assets),
      }
    }
  }
  return best
}

/**
 * The releases in GitHub's Atom feed, in the shape `pickUpdate` reads. The API allows 60 questions
 * an hour per internet address, which an office can use up; the feed has no such limit.
 */
export function releasesInFeed(xml: string, repoUrl: string): { tag_name: string }[] {
  const start = `href="${repoUrl}/releases/tag/`
  return xml
    .split(start)
    .slice(1)
    .map((part) => ({ tag_name: part.slice(0, part.indexOf('"')) }))
}

/** The release an address of our own repository points at; null for any other address. */
export function releaseInAddress(address: string, repoUrl: string): { tag_name: string } | null {
  const start = `${repoUrl}/releases/tag/`
  return address.startsWith(start) ? { tag_name: address.slice(start.length) } : null
}
