import { useState } from 'react'
import changelog from '@/changelog.json'
import { REPO_URL } from '@/lib/app'
import { releaseDate } from '@/lib/time'
import { Group, Row } from './kit'

interface Version {
  version: string
  /** The day of its last change, such as 2026-12-22. */
  date: string
  items: { kind: string; text: string; pr?: number }[]
}

/**
 * Written when a release is built (scripts/changelog.mjs) and packed with the app, so it works
 * offline and asks nobody. A copy that is built by hand has none. The lines are in English: they
 * are the titles of the changes.
 */
const VERSIONS = changelog as Version[]
const KINDS: Record<string, string> = { new: 'New', fixed: 'Fixed', faster: 'Faster' }

export function WhatsNew() {
  const [all, setAll] = useState(false)
  const shown = all ? VERSIONS : VERSIONS.slice(0, 1)
  return (
    <Group>
      <Row
        id="whats-new"
        title="What’s new"
        hint={VERSIONS.length === 0 && 'Every version and what changed in it is on GitHub.'}
        stacked
      >
        {shown.map((v) => (
          <VersionChanges key={v.version} version={v} />
        ))}
        <div className="update-actions">
          {VERSIONS.length > 1 && (
            <button
              type="button"
              className="btn"
              aria-expanded={all}
              onClick={() => setAll((a) => !a)}
            >
              {all ? 'Show less' : 'Show older versions'}
            </button>
          )}
          <a className="btn" href={`${REPO_URL}/releases`} target="_blank" rel="noreferrer">
            All versions on GitHub
          </a>
        </div>
      </Row>
    </Group>
  )
}

function VersionChanges({ version: { version, date, items } }: { version: Version }) {
  return (
    <section className="changes" aria-label={`Version ${version}`}>
      <h4>
        {version} <span className="fine">{releaseDate(date)}</span>
      </h4>
      {items.length === 0 && <p className="fine">Only work behind the scenes.</p>}
      {Object.entries(KINDS).map(([kind, title]) => {
        const lines = items.filter((i) => i.kind === kind)
        if (lines.length === 0) return null
        return (
          <div key={kind}>
            <b>{title}</b>
            <ul>
              {lines.map((line) => (
                <li key={line.text}>{line.text}</li>
              ))}
            </ul>
          </div>
        )
      })}
    </section>
  )
}
