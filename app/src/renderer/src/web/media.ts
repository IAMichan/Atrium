import type { Tunnel } from './tunnel'

/** Where the page finds photos, videos and files. sw.js answers this address. */
export const MEDIA_BASE = '/~computer'

interface MediaRequest {
  type: 'media'
  path: string
  range: string | null
}

/**
 * An <img> or <video> cannot use the tunnel by itself. A service worker takes those requests
 * and asks this page, which has the keys, for the bytes. The worker keeps nothing.
 */
export async function serveMedia(tunnel: Tunnel): Promise<void> {
  const workers = navigator.serviceWorker as ServiceWorkerContainer | undefined
  if (!workers) return // photos stay empty, everything else works
  workers.addEventListener('message', (e: MessageEvent<MediaRequest>) => {
    const port = e.ports[0]
    if (e.data?.type !== 'media' || !port || !e.data.path.startsWith('/v1/media/')) return
    const stop = new AbortController()
    port.onmessage = () => stop.abort()
    void answer(tunnel, e.data, port, stop.signal)
  })
  workers.startMessages()
  try {
    await workers.register('/sw.js')
    const { active } = await workers.ready
    if (workers.controller) return
    // The first visit, or a reload that went around the worker.
    await new Promise<void>((resolve) => {
      workers.addEventListener('controllerchange', () => resolve(), { once: true })
      active?.postMessage({ type: 'claim' })
      setTimeout(resolve, 3000)
    })
  } catch (error) {
    console.error('Photos and videos will not load', error)
  }
}

async function answer(
  tunnel: Tunnel,
  { path, range }: MediaRequest,
  port: MessagePort,
  signal: AbortSignal,
): Promise<void> {
  try {
    const res = await tunnel.fetch(path, {
      method: 'GET',
      headers: range ? { Range: range } : {},
      signal,
    })
    port.postMessage({ status: res.status, headers: [...res.headers] })
    const reader = res.body?.getReader()
    for (;;) {
      const next = await reader?.read()
      if (!next || next.done) break
      port.postMessage({ data: next.value }, [next.value.buffer])
    }
    port.postMessage({ end: true })
  } catch {
    port.postMessage({ failed: true })
  }
}
