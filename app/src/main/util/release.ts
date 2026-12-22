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
  /** File names of the release with their size in bytes. */
  assets: Map<string, number>
}

/** A beta also looks for newer betas; the "latest release" of GitHub never is one. */
export function releasesPath(current: string): string {
  return parseVersion(current)?.pre.length ? '/releases?per_page=10' : '/releases/latest'
}

function assetSizes(value: unknown): Map<string, number> {
  const sizes = new Map<string, number>()
  if (!Array.isArray(value)) return sizes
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
 * never a downgrade. Someone on a stable version only gets stable versions.
 */
export function pickUpdate(
  answer: unknown,
  current: string,
  repoUrl: string,
): PickedRelease | null {
  const beta = !!parseVersion(current)?.pre.length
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
    if (!parsed || (parsed.pre.length && !beta)) continue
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
