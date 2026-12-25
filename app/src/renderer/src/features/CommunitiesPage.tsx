import { useEffect, useMemo } from 'react'
import { Avatar } from '@/components/Avatar'
import { useAllConversations } from '@/hooks/useConversations'
import { useNow } from '@/hooks/useNow'
import { communitiesOf, type CommunityRow } from '@/lib/community'
import { displayName } from '@/lib/files'
import { formatRelative } from '@/lib/time'
import { useStore } from '@/store'

export const groupCount = (n: number): string => (n === 1 ? '1 group' : `${n} groups`)

/** The communities of WhatsApp. Each one opens the list of its groups. */
export function CommunitiesPage() {
  const all = useAllConversations()
  const loaded = useStore((s) => s.loaded)
  const list = useMemo(() => communitiesOf(all), [all])
  useEffect(() => {
    // A community can have archived groups only.
    if (loaded) void useStore.getState().loadArchived()
  }, [loaded])

  return (
    <main className="page all-files scroll">
      <div className="all-files-in calls-page">
        <header>
          <h1>Communities</h1>
          <p>The WhatsApp communities you are in, with their groups.</p>
        </header>
        {loaded && list.length === 0 && (
          <div className="empty">
            <h2>No communities yet</h2>
            <p>Communities you join on WhatsApp show up here.</p>
          </div>
        )}
        <div>
          {list.map((community) => (
            <Row key={community.id} community={community} />
          ))}
        </div>
      </div>
    </main>
  )
}

function Row({ community: c }: { community: CommunityRow }) {
  const now = useNow()
  return (
    <button
      type="button"
      className="community-row"
      onClick={() => useStore.getState().openCommunity(c.id)}
    >
      <Avatar name={c.name} seed={c.id} url={c.avatar_url} size={48} square />
      <span className="calls-text">
        <strong className="truncate">
          <bdi>{displayName(c.name)}</bdi>
        </strong>
        <span className="calls-what">{groupCount(c.groups)}</span>
      </span>
      <span className="community-side">
        <span className="calls-time">{formatRelative(c.lastActivityAt, now)}</span>
        {c.unread > 0 && (
          <span className="count" aria-label={`${c.unread} unread`}>
            {c.unread}
          </span>
        )}
      </span>
    </button>
  )
}
