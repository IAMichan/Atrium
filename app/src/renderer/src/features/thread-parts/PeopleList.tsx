import { Search, X } from 'lucide-react'
import { useMemo, useRef, useState, type ReactNode } from 'react'
import { Virtualizer } from 'virtua'
import { Avatar } from '@/components/Avatar'
import { displayName } from '@/lib/files'
import { matchPeople } from '@/lib/people'

/** From this many people on, a search field helps. */
const SEARCH_FROM = 12
const ROW = 44

export interface PersonRow {
  /** One person can be in the list twice, with two reactions. */
  key: string
  id: string
  name: string
  avatar_url?: string
  /** Shown instead of the name. */
  label?: ReactNode
  end?: ReactNode
}

/** People below each other, with search. Only the rows in view are drawn, so thousands are fine. */
export function PeopleList({ rows }: { rows: PersonRow[] }) {
  const [query, setQuery] = useState('')
  const scroller = useRef<HTMLDivElement>(null)
  const searchable = rows.length >= SEARCH_FROM
  const shown = useMemo(
    () => (searchable ? matchPeople(rows, query) : rows),
    [rows, query, searchable],
  )
  return (
    <>
      {searchable && (
        <label className="side-field people-search">
          <Search size={14} aria-hidden="true" />
          <input
            value={query}
            placeholder="Search people"
            aria-label="Search people"
            autoComplete="off"
            spellCheck={false}
            onChange={(e) => {
              setQuery(e.target.value)
              scroller.current?.scrollTo({ top: 0 })
            }}
            // In a dialog Enter would press its button.
            onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()}
          />
          {query && (
            <button type="button" aria-label="Clear search" onClick={() => setQuery('')}>
              <X size={13} />
            </button>
          )}
        </label>
      )}
      {searchable && shown.length === 0 && (
        <p className="people-none">Nobody matches “{query.trim()}”.</p>
      )}
      <div className="people-list scroll" ref={scroller}>
        <Virtualizer scrollRef={scroller} as="ul" item="li" itemSize={ROW}>
          {shown.map((p) => (
            <div key={p.key} className="people-row">
              <Avatar name={p.name} seed={p.id} url={p.avatar_url} size={32} />
              {p.label ?? <bdi className="truncate">{displayName(p.name) || 'Unknown'}</bdi>}
              {p.end}
            </div>
          ))}
        </Virtualizer>
      </div>
    </>
  )
}
