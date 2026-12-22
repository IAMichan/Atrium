import { useSyncExternalStore } from 'react'

/** Whether T3 Code is on this computer. Asked once; the answer decides if its menu items show. */
let installed = false
let asked = false
const listeners = new Set<() => void>()

function ask(): void {
  if (asked) return
  asked = true
  void (window.atrium?.t3Installed?.() ?? Promise.resolve(false))
    .then((value) => {
      if (value === installed) return
      installed = value
      listeners.forEach((listener) => listener())
    })
    .catch(() => undefined)
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  ask()
  return () => listeners.delete(listener)
}

export const useT3 = (): boolean => useSyncExternalStore(subscribe, () => installed)

export function t3Installed(): boolean {
  ask()
  return installed
}
