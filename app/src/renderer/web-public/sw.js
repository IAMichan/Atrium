// The service worker of Atrium in the browser. Photos, videos and files are on the person's own
// computer. Only the page has the keys to get them, so this passes each request on to the page
// (src/web/media.ts) and streams back what it answers. Nothing is cached.

const BASE = '/~computer'
/** Players ask for "everything from here"; they get this much and come back for more. */
const PIECE = 2 << 20

self.addEventListener('install', () => void self.skipWaiting())
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()))
self.addEventListener('message', (event) => {
  if (event.data?.type === 'claim') event.waitUntil(self.clients.claim())
})

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url)
  if (url.origin !== location.origin || !url.pathname.startsWith(`${BASE}/v1/media/`)) return
  event.respondWith(
    event.request.method === 'GET' ? media(event, url) : new Response(null, { status: 405 }),
  )
})

function piece(range) {
  const m = /^bytes=(\d+)-(\d*)$/.exec(range ?? '')
  if (!m) return range
  const from = Number(m[1])
  const to = m[2] ? Math.min(Number(m[2]), from + PIECE - 1) : from + PIECE - 1
  return `bytes=${from}-${to}`
}

async function page(event) {
  const asking = event.clientId && (await self.clients.get(event.clientId))
  return asking || (await self.clients.matchAll({ type: 'window' }))[0]
}

async function media(event, url) {
  const client = await page(event)
  if (!client) return new Response(null, { status: 404 })
  const { port1: port, port2 } = new MessageChannel()
  return new Promise((resolve) => {
    let body = null
    let answered = false
    const fail = () => {
      if (answered) body?.error(new Error('The computer is gone'))
      else resolve(new Response(null, { status: 504 }))
      answered = true
      port.close()
    }
    // A page that is closing does not answer any more.
    const timer = setTimeout(fail, 60_000)
    port.onmessage = ({ data: m }) => {
      if (m.status) {
        clearTimeout(timer)
        answered = true
        const headers = new Headers(m.headers)
        // These files come from strangers: whatever they are, they may not run here.
        headers.set('Content-Security-Policy', "default-src 'none'; sandbox")
        headers.set('X-Content-Type-Options', 'nosniff')
        headers.set('Cache-Control', 'no-store')
        const stream = new ReadableStream({
          start: (c) => void (body = c),
          cancel: () => port.postMessage('stop'),
        })
        const empty = m.status === 204 || m.status === 304
        resolve(new Response(empty ? null : stream, { status: m.status, headers }))
      } else if (m.data) body?.enqueue(m.data)
      else if (m.end) {
        body?.close()
        port.close()
      } else if (m.failed) {
        clearTimeout(timer)
        fail()
      }
    }
    client.postMessage(
      {
        type: 'media',
        path: url.pathname.slice(BASE.length) + url.search,
        range: piece(event.request.headers.get('Range')),
      },
      [port2],
    )
  })
}
