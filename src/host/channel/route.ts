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

export function registerInfoCardRoute(sub: any, handler: any): void {
  sub.effect(() => sub.webServer.register({
    kind: 'prefix',
    path: CHANNEL,
    handler: async (request: any, response: any) => {
      const headers = { headers: request.headers }
      if (sub.connection.requestRejection(headers) !== undefined) {
        response.writeHead(403)
        response.end('forbidden')
        return
      }
      const admission = sub.connection.admit(headers)
      if ('rejection' in admission) {
        response.writeHead(admission.rejection)
        response.end(admission.rejection === 401 ? 'unauthorized' : 'forbidden')
        return
      }
      if (admission.peer.principal.kind !== 'owner') {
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