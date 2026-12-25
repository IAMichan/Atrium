import { useEffect, useRef, type ReactNode } from 'react'

export interface Suggestion {
  key: string
  label: ReactNode
  hint?: string
}

interface Props {
  items: Suggestion[]
  index: number
  title: string
  onPick: (index: number) => void
  onHover: (index: number) => void
}

/** The id of a suggestion, so the field can say which one is picked. */
export const suggestId = (index: number): string => `composer-suggest-${index}`

/** The small list above the composer for @names, :emoji and /snippets. The field keeps focus. */
export function SuggestList({ items, index, title, onPick, onHover }: Props) {
  const active = useRef<HTMLLIElement>(null)
  useEffect(() => {
    // Not returned: it can be a promise, and React takes what comes back for a clean-up.
    void active.current?.scrollIntoView({ block: 'nearest' })
  }, [index])
  return (
    <ul className="suggest scroll" role="listbox" aria-label={title} id="composer-suggest">
      {items.map((item, i) => (
        <li
          key={item.key}
          id={suggestId(i)}
          ref={i === index ? active : undefined}
          role="option"
          aria-selected={i === index}
          className="suggest-item"
          onMouseDown={(e) => {
            e.preventDefault()
            onPick(i)
          }}
          onMouseMove={() => i !== index && onHover(i)}
        >
          <span className="suggest-label truncate">{item.label}</span>
          {item.hint && <span className="suggest-hint truncate">{item.hint}</span>}
        </li>
      ))}
    </ul>
  )
}
