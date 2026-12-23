import { createElement, useEffect, useState, type ComponentType } from 'react'

type Load = () => Promise<unknown>

const waiting = new Set<Load>()

/**
 * A screen that is not part of the first picture. Its code is in a file of its own, so the window
 * opens without reading it, and `loadLater` fetches it once the inbox is there. From then on it
 * shows in the same frame, which is why this is not React.lazy: that always draws nothing first.
 */
export function later<P extends object>(load: () => Promise<ComponentType<P>>): ComponentType<P> {
  let ready: ComponentType<P> | null = null
  let busy: Promise<void> | null = null
  const fetch = (): Promise<void> =>
    (busy ??= load().then(
      (component) => {
        ready = component
      },
      (error: unknown) => {
        busy = null // the next time it is asked for tries again
        throw error
      },
    ))
  waiting.add(fetch)

  return function Later(props: P) {
    const [, setReady] = useState(ready !== null)
    useEffect(() => {
      // It can have come in between drawing nothing and this moment.
      if (ready) {
        setReady(true)
        return
      }
      let gone = false
      fetch()
        .then(() => !gone && setReady(true))
        .catch((error: unknown) => console.error('Could not load a screen', error))
      return () => {
        gone = true
      }
    }, [])
    return ready ? createElement(ready, props) : null
  }
}

/** Fetches every screen that was left out, one at a time and only while the window has nothing to do. */
export function loadLater(): void {
  const next = (): void => {
    const [load] = waiting
    if (!load) return
    waiting.delete(load)
    requestIdleCallback(
      () =>
        void load()
          .catch(() => undefined)
          .then(next),
      { timeout: 2000 },
    )
  }
  next()
}
