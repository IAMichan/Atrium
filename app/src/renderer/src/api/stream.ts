import type { StreamEvent } from './types'
import type { StreamHandle, StreamHandlers } from './client'

const BACKOFF = [500, 1000, 2000, 4000, 8000]

/** WebSocket that reconnects with backoff and resumes from the last seen sequence number. */
export function openReconnectingStream(
  /** The URL may need a fresh single-use ticket, so it can be asynchronous. */
  buildUrl: (lastSeq: number | undefined) => string | Promise<string>,
  handlers: StreamHandlers,
): StreamHandle {
  let socket: WebSocket | null = null
  let closed = false
  let attempt = 0
  let lastSeq: number | undefined
  let timer: ReturnType<typeof setTimeout> | undefined

  const retry = (): void => {
    if (closed) return
    handlers.onStatus('closed')
    const delay = BACKOFF[Math.min(attempt, BACKOFF.length - 1)] ?? 8000
    attempt += 1
    timer = setTimeout(connect, delay)
  }

  const connect = (): void => {
    if (closed) return
    handlers.onStatus('connecting')
    const url = buildUrl(lastSeq)
    if (typeof url === 'string') open(url)
    else url.then((u) => open(u), retry)
  }

  const open = (url: string): void => {
    if (closed) return
    const ws = new WebSocket(url)
    socket = ws
    ws.onopen = () => {
      attempt = 0
      handlers.onStatus('open')
    }
    ws.onmessage = (message: MessageEvent<string>) => {
      let event: StreamEvent
      try {
        event = JSON.parse(message.data) as StreamEvent
      } catch {
        return // Ignore malformed frames.
      }
      // A hello only moves the cursor when older events can no longer be replayed.
      const skip =
        event.type === 'hello' &&
        lastSeq !== undefined &&
        !(event.data as { resync?: boolean }).resync
      if (typeof event.seq === 'number' && !skip) lastSeq = event.seq
      try {
        handlers.onEvent(event)
      } catch (error) {
        // One bad event must not stop the stream, but it must not go unnoticed either.
        console.error('Could not handle an event', event.type, error)
      }
    }
    ws.onclose = retry
    ws.onerror = () => ws.close()
  }

  connect()
  return {
    close: () => {
      closed = true
      if (timer) clearTimeout(timer)
      socket?.close()
    },
  }
}
