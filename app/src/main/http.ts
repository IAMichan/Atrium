import { net, session, type Session } from 'electron'

export interface HttpOptions {
  url: string
  method?: 'GET' | 'POST'
  headers?: Record<string, string>
  body?: Buffer
  timeoutMs: number
  /** The request is cut off when the answer is bigger than this. */
  maxBytes: number
  session?: Session
  /** Gives a redirect back as the answer, with its `location`, instead of failing. */
  reportRedirect?: boolean
}

export interface HttpResult {
  status: number
  headers: Record<string, string>
  body: Buffer
}

export class HttpError extends Error {
  constructor(
    message: string,
    readonly kind: 'timeout' | 'network' | 'too-large',
  ) {
    super(message)
  }
}

/** Proxy login for main-process requests; set together with the proxy setting. */
let proxyCredentials: { host: string; user: string; password: string } | null = null
export function setProxyCredentials(value: typeof proxyCredentials): void {
  proxyCredentials = value
}

/**
 * Requests go through Chromium's network stack, so the system and app proxy apply.
 * Redirects are never followed: a redirect could carry a key to another host.
 */
export function httpRequest(options: HttpOptions): Promise<HttpResult> {
  return new Promise((resolve, reject) => {
    const request = net.request({
      url: options.url,
      method: options.method ?? 'GET',
      session: options.session ?? session.defaultSession,
      redirect: 'manual',
    })
    for (const [name, value] of Object.entries(options.headers ?? {}))
      request.setHeader(name, value)

    let settled = false
    const done = (error: Error | null, result?: HttpResult): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      if (error) {
        request.abort()
        reject(error)
      } else if (result) resolve(result)
    }
    const timer = setTimeout(
      () => done(new HttpError('The request took too long.', 'timeout')),
      options.timeoutMs,
    )

    request.on('login', (authInfo, callback) => {
      if (authInfo.isProxy && proxyCredentials && authInfo.host === proxyCredentials.host) {
        callback(proxyCredentials.user, proxyCredentials.password)
      } else callback()
    })
    request.on('redirect', (status, _method, location) => {
      if (options.reportRedirect) {
        done(null, { status, headers: { location }, body: Buffer.alloc(0) })
      }
      request.abort()
    })
    request.on('error', (error) => done(new HttpError(error.message, 'network')))
    request.on('abort', () => done(new HttpError('The request was cancelled.', 'network')))
    request.on('response', (response) => {
      const headers: Record<string, string> = {}
      for (const [name, value] of Object.entries(response.headers)) {
        headers[name.toLowerCase()] = Array.isArray(value) ? value.join(', ') : value
      }
      const chunks: Buffer[] = []
      let size = 0
      response.on('data', (chunk) => {
        size += chunk.length
        if (size > options.maxBytes) {
          done(new HttpError('The answer is too large.', 'too-large'))
          return
        }
        chunks.push(chunk)
      })
      response.on('end', () =>
        done(null, { status: response.statusCode, headers, body: Buffer.concat(chunks) }),
      )
      response.on('error', (error) => done(new HttpError(error.message, 'network')))
      response.on('aborted', () => done(new HttpError('The connection was cut off.', 'network')))
    })
    if (options.body) request.write(options.body)
    request.end()
  })
}
