import type { CSSProperties } from 'react'
import type { NetworkID } from '@/api/types'
import { LOGOS } from '@/lib/logos'
import { networkInfo, type NetworkInfo } from '@/lib/networks'
import { useStore } from '@/store'

export function useNetwork(id: NetworkID): NetworkInfo {
  const networks = useStore((s) => s.networks)
  return networkInfo(networks, id)
}

/** The size chosen in Appearance (--logo-scale on the page) multiplies every badge. */
const scaled = (px: number): string => `calc(${px}px * var(--logo-scale, 1))`

/**
 * The mark of a network, in its own colours unless Appearance asks for quiet ones (one colour, that
 * of the text). `brand` always shows the colours, for where you choose a network. See data-logo-tone
 * in tokens.css.
 */
export function NetworkBadge({
  id,
  size = 20,
  brand = false,
}: {
  id: NetworkID
  size?: number
  brand?: boolean
}) {
  const info = useNetwork(id)
  const logo = LOGOS[id]
  const mark = Math.round(size * (logo?.scale ?? 0) * 2) / 2
  const style = {
    width: scaled(size),
    height: scaled(size),
    borderRadius: scaled(Math.round(size * 0.28)),
    fontSize: scaled(Math.round(size * 0.5)),
    '--tile': logo?.tile ?? info.color,
  } as CSSProperties
  return (
    <span className={brand ? 'net-badge brand' : 'net-badge'} aria-hidden="true" style={style}>
      {logo?.image && (
        <img src={logo.image} alt="" style={{ width: scaled(mark), height: scaled(mark) }} />
      )}
      {logo ? (
        <svg
          width={mark}
          height={mark}
          viewBox="0 0 24 24"
          fill="#fff"
          style={{ width: scaled(mark), height: scaled(mark) }}
        >
          {logo.paths.map((p) => (
            <path key={p.d} d={p.d} fill={p.fill} />
          ))}
        </svg>
      ) : (
        info.letter
      )}
    </span>
  )
}
