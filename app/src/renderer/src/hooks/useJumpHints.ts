import { useEffect, useState } from 'react'
import { isMac } from '@/lib/keys'

/** Long enough that Ctrl+C and friends never make the numbers flash. */
const HOLD_MS = 400

/** True while only Ctrl (Cmd on a Mac) is held, so the inbox can show which number opens what. */
export function useJumpHints(): boolean {
  const [shown, setShown] = useState(false)
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const hide = (): void => {
      clearTimeout(timer)
      timer = undefined
      setShown(false)
    }
    const down = (event: KeyboardEvent): void => {
      if (event.key !== (isMac ? 'Meta' : 'Control')) hide()
      else if (!event.repeat) {
        clearTimeout(timer)
        timer = setTimeout(() => setShown(true), HOLD_MS)
      }
    }
    window.addEventListener('keydown', down, true)
    window.addEventListener('keyup', hide, true)
    window.addEventListener('pointerdown', hide, true)
    window.addEventListener('blur', hide)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('keydown', down, true)
      window.removeEventListener('keyup', hide, true)
      window.removeEventListener('pointerdown', hide, true)
      window.removeEventListener('blur', hide)
    }
  }, [])
  return shown
}
