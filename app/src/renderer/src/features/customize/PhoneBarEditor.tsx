import { ArrowDown, ArrowUp, Plus, RotateCcw, X } from 'lucide-react'
import { PHONE_PAGES, usePhoneTabs } from '@/hooks/usePhoneTabs'
import { MAX_PHONE_TABS, moved, PHONE_TABS, type PhoneTab } from '@/lib/phoneTabs'
import { useStore } from '@/store'

/** Which pages the bar at the bottom of a phone has, and in which order. */
export function PhoneBarEditor() {
  const { tabs } = usePhoneTabs()
  const own = useStore((s) => s.prefs.phoneTabs.length > 0)
  const save = (next: PhoneTab[]): void => useStore.getState().setPref('phoneTabs', next)
  const full = tabs.length >= MAX_PHONE_TABS

  return (
    <div className="bar-editor">
      <ol aria-label="In the bar">
        {tabs.map((id, i) => {
          const { icon: Icon, label } = PHONE_PAGES[id]
          return (
            <li key={id}>
              <Icon size={18} aria-hidden="true" />
              <span className="truncate">{label}</span>
              <button
                type="button"
                className="icon-btn small"
                aria-label={`Move ${label} forward`}
                disabled={i === 0}
                onClick={() => save(moved(tabs, id, -1))}
              >
                <ArrowUp size={16} />
              </button>
              <button
                type="button"
                className="icon-btn small"
                aria-label={`Move ${label} back`}
                disabled={i === tabs.length - 1}
                onClick={() => save(moved(tabs, id, 1))}
              >
                <ArrowDown size={16} />
              </button>
              <button
                type="button"
                className="icon-btn small"
                aria-label={`Take ${label} out of the bar`}
                disabled={id === 'chats'}
                onClick={() => save(tabs.filter((t) => t !== id))}
              >
                <X size={16} />
              </button>
            </li>
          )
        })}
      </ol>
      <div className="toggle-chips" role="group" aria-label="Add to the bar">
        {PHONE_TABS.filter((id) => !tabs.includes(id)).map((id) => (
          <button key={id} type="button" disabled={full} onClick={() => save([...tabs, id])}>
            <Plus size={14} aria-hidden="true" /> {PHONE_PAGES[id].label}
          </button>
        ))}
      </div>
      {own && (
        <button type="button" className="btn" onClick={() => save([])}>
          <RotateCcw size={14} aria-hidden="true" /> Let Atrium choose
        </button>
      )}
    </div>
  )
}
