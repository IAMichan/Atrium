import { useEffect, useRef, useState } from 'react'
import { NetworkBadge } from '@/components/NetworkBadge'
import { Face } from './Face'

const LINES = [
  { on: 'whatsapp', text: 'We found a cabin by the lake!' },
  { on: 'instagram', text: 'The view from the porch', photo: true },
  { on: 'whatsapp', text: 'Two nights, or three?' },
  { on: 'instagram', text: 'The water is warm already' },
  { on: 'whatsapp', text: 'I say three.', mine: true },
] as const

/** Two chats with one person that become one, with the messages in the order they came. */
export function Merge() {
  const [merged, setMerged] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>
    const watch = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting) return
        watch.disconnect()
        timer = setTimeout(() => setMerged(true), 1100)
      },
      { threshold: 0.6 },
    )
    if (box.current) watch.observe(box.current)
    return () => {
      watch.disconnect()
      clearTimeout(timer)
    }
  }, [])
  return (
    <section className="land-merge land-wide">
      <div className="land-copy">
        <h2>One person, one conversation.</h2>
        <p>
          Sanne writes on WhatsApp and sends photos on Instagram. Merge the two, and you read one
          story instead of two halves.
        </p>
        <button
          type="button"
          role="switch"
          aria-checked={merged}
          className="land-switch"
          onClick={() => setMerged(!merged)}
        >
          <i aria-hidden="true" />
          Merge the chats
        </button>
      </div>
      <div className="land-pair" ref={box} data-merged={merged} aria-hidden="true">
        {(['whatsapp', 'instagram'] as const).map((id) => (
          <div key={id} className={`land-sheet ${id}`}>
            <span className="land-portrait">
              <Face who="sanne" />
              <NetworkBadge id={id} size={18} brand />
            </span>
            <b>Sanne Verhoef</b>
          </div>
        ))}
        {LINES.map((line, i) => (
          <p
            key={line.text}
            className={`land-line ${line.on} n${i}${'mine' in line ? ' mine' : ''}`}
            style={{ '--i': i } as React.CSSProperties}
          >
            {'photo' in line && <Lake />}
            {line.text}
            <NetworkBadge id={line.on} size={16} brand />
          </p>
        ))}
      </div>
    </section>
  )
}

function Lake() {
  return (
    <svg viewBox="0 0 200 96" preserveAspectRatio="xMidYMid slice">
      <rect width="200" height="96" fill="#f8d9b8" />
      <circle cx="132" cy="38" r="11" fill="#fff6e2" />
      <path d="M0 52q36-34 72-8t62-6 66 10v20H0z" fill="#8fc1b8" />
      <path d="M0 60q50-18 96-4t104-4v14H0z" fill="#2c7a70" />
      <path d="M0 64h200v32H0z" fill="#5fb0a8" />
      <path d="M112 68h40M118 74h28M124 80h16" stroke="#fff6e2" strokeWidth="2" opacity=".75" />
    </svg>
  )
}
