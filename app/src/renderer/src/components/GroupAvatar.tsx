import type { Conversation } from '@/lib/merge'
import { Avatar } from './Avatar'

/** A group in a community: the photo of the community, with that of the group in front of it. */
export function GroupAvatar({
  conversation: c,
  size,
}: {
  conversation: Conversation
  size: number
}) {
  const community = c.inCommunity
  const title = c.title || 'Unnamed chat'
  // A group without a photo of its own gets the one of its community, which is there already.
  const own = c.avatarUrl === community?.avatar_url ? undefined : c.avatarUrl
  const each = Math.round(size * 0.68)
  return (
    <span className="avatar group-avatar" style={{ width: size, height: size }}>
      {community && (
        <Avatar
          name={community.name}
          seed={community.id}
          url={community.avatar_url}
          size={each}
          square
        />
      )}
      <Avatar name={title} seed={c.key} url={own} size={each} networks={c.networks} />
    </span>
  )
}
