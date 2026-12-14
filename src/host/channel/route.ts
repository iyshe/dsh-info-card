/** Owner-only POST route for the info card panel channel. */
export const CHANNEL = '/info-card'
const MAX_BODY = 65_536

function readJsonBody(request: any): Promise<any> {
  return new Promise((resolve, reject) => {
    let total = 0
    const chunks: any[] = []
    request.on('data', (chunk: any) => {
      total += chunk.length
      if (total > MAX_BODY) {
        reject(Object.assign(new Error('request body is too large'), { code: 'request-too-large' }))
        request.destroy()
        return
      }
      chunks.push(chunk)
    })
    request.on('end', () => {
      try {
        const text = Buffer.concat(chunks).toString('utf8')
        resolve(text === '' ? {} : JSON.parse(text))
      } catch {
        reject(Object.assign(new Error('request body is not JSON'), { code: 'bad-json' }))
      }
    })
    request.on('error', reject)
  })
}

function sendJson(response: any, status: number, body: unknown): void {
  const text = JSON.stringify(body)
  response.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  response.end(text)
}

/**
 * The Peer this request speaks for.
 *
 * DSH 0.3.0's web server admits a `required` route itself and passes the Peer
 * to the handler, so the route never re-checks the fence. Carriers that pass
 * no Peer fall back to `connection.admit`, which applies the same Host/Origin
 * fence and returns the first credential verifier's Peer.
 * @param {any} sub - the context holding `connection`.
 * @param {any} request - incoming HTTP request.
 * @param {any} peer - Peer handed over by the carrier, when it admits routes.
 * @returns {any} `{ peer }` or `{ rejection: 401 | 403 | 503 }`.
 */
function admitRequest(sub: any, request: any, peer: any): any {
  if (peer !== undefined && peer !== null) return { peer }
  const admit = sub.connection?.admit
  if (typeof admit !== 'function') return { rejection: 401 }
  return admit({
    headers: request.headers,
    method: request.method,
    url: request.url,
    signal: request.signal,
    socket: request.socket,
  }) ?? { rejection: 401 }
}

export function registerInfoCardRoute(sub: any, handler: any): void {
  sub.effect(() => sub.webServer.register({
    kind: 'prefix',
    path: CHANNEL,
    // The carrier passes the admitted Peer as the third argument. `admit` is
    // the fallback only: DSH 0.3.0 removed the old `connection.requestRejection`
    // pre-check, and `admit` already carries the Host/Origin fence.
    handler: async (request: any, response: any, peer: any) => {
      const admission = admitRequest(sub, request, peer)
      if ('rejection' in admission) {
        response.writeHead(admission.rejection, { 'cache-control': 'no-store' })
        response.end(
          admission.rejection === 401 ? 'unauthorized'
            : admission.rejection === 503 ? 'authentication unavailable'
              : 'forbidden',
        )
        return
      }
      if (admission.peer?.principal?.kind !== 'owner') {
        response.writeHead(403)
        response.end('forbidden')
        return
      }
      if (request.method !== 'POST') {
        response.writeHead(405, { allow: 'POST' })
        response.end()
        return
      }
      const pathname = new URL(request.url ?? '/', 'http://localhost').pathname
      if (!pathname.startsWith(`${CHANNEL}/`)) {
        response.writeHead(404)
        response.end()
        return
      }
      const endpoint = decodeURIComponent(pathname.slice(CHANNEL.length + 1))
      const mediaType = String(request.headers['content-type'] ?? '').split(';', 1)[0].trim().toLowerCase()
      if (mediaType !== 'application/json') {
        response.writeHead(415)
        response.end('content type must be application/json')
        return
      }
      let payload
      try {
        payload = await readJsonBody(request)
      } catch (error: any) {
        sendJson(response, 400, { ok: false, error: { code: error.code ?? 'bad-request', message: error.message, details: {} } })
        return
      }
      const result = await handler(endpoint, payload, admission.peer.signal)
      sendJson(response, 200, result)
    },
  }), 'info-card: panel route')
}
