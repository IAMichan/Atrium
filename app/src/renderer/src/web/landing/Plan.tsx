import { Globe } from 'lucide-react'
import { Logo } from '@/components/Logo'
import { NetworkBadge } from '@/components/NetworkBadge'

/** Where each network stands around the house, and the line through its own door. */
const AROUND = [
  { id: 'whatsapp', x: 60, y: 120, line: 'M60 120H214Q240 120 240 146V200' },
  { id: 'signal', x: 280, y: 44, line: 'M280 44V200' },
  { id: 'telegram', x: 500, y: 120, line: 'M500 120H346Q320 120 320 146V200' },
  { id: 'slack', x: 60, y: 260, line: 'M60 260H210' },
  { id: 'instagram', x: 500, y: 260, line: 'M500 260H350' },
]

/** The floor plan of a house with an atrium: the networks come in directly, and your browser too. */
export function Plan() {
  return (
    <div className="land-plan" aria-hidden="true">
      <svg viewBox="0 0 560 540">
        <path
          className="walls"
          d="M130 96V84H256M304 84H430V96M430 144V236M430 284V420H304M256 420H130V284M130 236V144"
        />
        <path
          className="rooms"
          d="M130 190H176M176 84V150M384 84V150M430 190H384M176 420V356M384 420V356M130 330H176M384 330H430"
        />
        <rect className="court" x="210" y="200" width="140" height="120" rx="4" />
        <rect className="pool" x="226" y="216" width="108" height="88" rx="2" />
        {AROUND.map((a, i) => (
          <g key={a.id}>
            <path className="way" d={a.line} />
            <circle className="walker" r="4.5">
              <animateMotion
                dur="3.6s"
                begin={`${i * -1.3}s`}
                repeatCount="indefinite"
                path={a.line}
              />
            </circle>
          </g>
        ))}
        <path className="way sealed" d="M280 320V496" />
        <circle className="walker" r="4.5">
          <animateMotion dur="3s" repeatCount="indefinite" path="M280 320V496" />
        </circle>
      </svg>
      {AROUND.map((a) => (
        <span key={a.id} style={{ left: `${a.x / 5.6}%`, top: `${a.y / 5.4}%` }}>
          <NetworkBadge id={a.id} size={40} brand />
        </span>
      ))}
      <span style={{ left: '50%', top: `${260 / 5.4}%` }}>
        <Logo size={56} />
      </span>
      <span className="land-tag" style={{ left: '50%', top: `${372 / 5.4}%` }}>
        Your computer
      </span>
      <span className="land-tag browser" style={{ left: '50%', top: `${504 / 5.4}%` }}>
        <Globe size={16} />
        Your browser
      </span>
    </div>
  )
}
