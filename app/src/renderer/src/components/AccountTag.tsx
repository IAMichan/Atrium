import type { CSSProperties } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { accountMark } from '@/lib/accounts'
import { useStore } from '@/store'

/**
 * Which of several accounts of one network something is on: its name on a tint of its colour, or
 * with `dot` only a dot in that colour. Shows nothing when the network has only one account.
 */
export function AccountTag({ accountId, dot = false }: { accountId: string; dot?: boolean }) {
  const mark = useStore(useShallow((s) => accountMark(s.accounts, accountId)))
  if (!mark) return null
  if (dot)
    return (
      <span
        className="account-dot"
        style={{ background: mark.color }}
        title={`Via ${mark.label}`}
        aria-hidden="true"
      />
    )
  return (
    <span
      className="account-tag"
      style={{ '--account': mark.color } as CSSProperties}
      title={`Via ${mark.label}`}
    >
      <bdi className="truncate">{mark.label}</bdi>
    </span>
  )
}
