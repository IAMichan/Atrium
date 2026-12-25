import { useEffect, useState } from 'react'
import { later } from '@/lib/later'
import { useStore } from '@/store'

// In the order in which people are likely to want them.
const CommandPalette = later(() => import('./CommandPalette').then((m) => m.CommandPalette))
const Viewer = later(() => import('./Viewer').then((m) => m.Viewer))
const Dialogs = later(() => import('./Dialogs').then((m) => m.Dialogs))

export function Overlays() {
  const dialog = useStore((s) => s.dialog !== null)
  const palette = useStore((s) => s.paletteOpen)
  const viewer = useStore((s) => s.lightbox !== null)
  return (
    <>
      {dialog && <Dialogs />}
      {palette && <CommandPalette />}
      {viewer && <Viewer />}
      <ToastView />
    </>
  )
}

const TOAST_MS = 5000

function ToastView() {
  const toast = useStore((s) => s.toast)
  const { dismissToast } = useStore.getState()
  // Somebody on their way to the button must not lose it: with the pointer or the focus on it, it stays.
  const [held, setHeld] = useState<number | null>(null)
  const stays = !!toast && held === toast.id
  useEffect(() => {
    if (!toast || stays) return
    const timer = setTimeout(dismissToast, TOAST_MS)
    return () => clearTimeout(timer)
  }, [toast, stays, dismissToast])
  const action = toast?.action ?? (toast?.undo && { label: 'Undo', run: toast.undo })
  return (
    <div role="status" aria-live="polite">
      {toast && (
        <div
          key={toast.id}
          className={`toast ${toast.tone}`}
          onPointerEnter={() => setHeld(toast.id)}
          onPointerLeave={() => setHeld(null)}
          onFocus={() => setHeld(toast.id)}
          onBlur={() => setHeld(null)}
        >
          <span>{toast.text}</span>
          {action && (
            <button
              onClick={() => {
                dismissToast()
                action.run()
              }}
            >
              {action.label}
            </button>
          )}
        </div>
      )}
    </div>
  )
}
