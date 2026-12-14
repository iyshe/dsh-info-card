/** Outbound request guard: HTTPS-only public endpoints, no redirects, bounded reads. */
import { lookup } from 'node:dns/promises'
import { isIP } from 'node:net'

/** A guard rejection with a stable code. */
export class FetchGuardError extends Error {
  code: string
  field: string
  /** @param {string} code @param {string} field @param {string} message */
  constructor(code: string, field: string, message: string) {
    super(message)
    this.code = code
    this.field = field
  }
}

function isPrivateV4(ip) {
  const octets = ip.split('.').map(Number)
  if (octets.length !== 4 || octets.some(value => !Number.isInteger(value) || value < 0 || value > 255)) return true
  const [a, b] = octets
  if (a === 0 || a === 10 || a === 127) return true
  if (a === 100 && b >= 64 && b <= 127) return true
  if (a === 169 && b === 254) return true
  if (a === 172 && b >= 16 && b <= 31) return true
  if (a === 192 && b === 168) return true
  if (a === 192 && b === 0 && octets[2] === 0) return true
  if (a === 198 && (b === 18 || b === 19)) return true
  if (a >= 224) return true
  return false
}

function isPrivateV6(ip) {
  const value = ip.toLowerCase()
  if (value === '::' || value === '::1') return true
  if (value.startsWith('fe8') || value.startsWith('fe9') || value.startsWith('fea') || value.startsWith('feb')) return true
  if (value.startsWith('fc') || value.startsWith('fd')) return true
  if (value.startsWith('::ffff:')) {
    const mapped = value.slice('::ffff:'.length)
    if (isIP(mapped) === 4) return isPrivateV4(mapped)
  }
  return false
}

/**
 * Reject addresses that reach the local machine, private networks or metadata.
 * @param {string} ip - IPv4 or IPv6 literal.
 * @returns {boolean} whether the address is off limits.
 */
export function isPrivateAddress(ip) {
  if (isIP(ip) === 4) return isPrivateV4(ip)
  if (isIP(ip) === 6) return isPrivateV6(ip)
  return true
}

/**
 * @param {unknown} raw - candidate endpoint.
 * @param {boolean} allowHttp - deployment switch for plain HTTP.
 * @returns {URL} parsed endpoint.
 */
export function assertSafeUrl(raw, allowHttp) {
  if (typeof raw !== 'string' || raw.trim() === '') throw new FetchGuardError('invalid-url', 'request.url', 'url is required')
  let url
  try {
    url = new URL(raw)
  } catch {
    throw new FetchGuardError('invalid-url', 'request.url', 'url is not valid')
  }
  if (url.protocol !== 'https:' && !(allowHttp && url.protocol === 'http:')) {
    throw new FetchGuardError('invalid-url', 'request.url', 'url must use https')
  }
  if (url.username !== '' || url.password !== '') throw new FetchGuardError('invalid-url', 'request.url', 'url must not embed credentials')
  if (url.hash !== '') throw new FetchGuardError('invalid-url', 'request.url', 'url must not carry a fragment')
  if (url.hostname === 'localhost') throw new FetchGuardError('private-address', 'request.url', 'loopback hosts are refused')
  return url
}

/**
 * Resolve the endpoint host and refuse private answers. Called both when a
 * definition is saved and again right before the request.
 * @param {URL} url - target endpoint.
 * @param {(host: string, options: object) => Promise<Array<{address: string}>>} [lookupImpl]
 */
export async function assertPublicHost(url, lookupImpl = lookup) {
  const host = url.hostname.replace(/^\[|\]$/g, '')
  if (isIP(host) !== 0) {
    if (isPrivateAddress(host)) throw new FetchGuardError('private-address', 'request.url', 'private addresses are refused')
    return
  }
  const answers = await lookupImpl(host, { all: true, verbatim: true })
  if (answers.length === 0) throw new FetchGuardError('dns-failure', 'request.url', 'host did not resolve')
  for (const answer of answers) {
    if (isPrivateAddress(answer.address)) {
      throw new FetchGuardError('private-address', 'request.url', 'host resolves to a private address')
    }
  }
}

async function readCapped(response, maxBytes, controller) {
  if (response.body === null || typeof response.body.getReader !== 'function') {
    const text = await response.text()
    if (Buffer.byteLength(text, 'utf8') > maxBytes) throw new FetchGuardError('response-too-large', 'request.url', 'response exceeds the size cap')
    return text
  }
  const reader = response.body.getReader()
  const chunks = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > maxBytes) {
      controller.abort(new Error('size'))
      throw new FetchGuardError('response-too-large', 'request.url', 'response exceeds the size cap')
    }
    chunks.push(Buffer.from(value))
  }
  return Buffer.concat(chunks).toString('utf8')
}

/**
 * Perform one guarded JSON request, optionally keeping a JSON error body.
 * @param {{url: string, method?: string, headers?: Record<string,string>, body?: string, timeoutMs?: number, maxBytes?: number, allowHttp?: boolean, allowTextJson?: boolean, signal?: AbortSignal}} input
 * @param {boolean} allowErrorStatus - return the parsed body for 4xx/5xx instead
 *   of throwing, so a signed API can read its own error envelope.
 * @returns {Promise<{status: number, json: unknown}>}
 */
async function readJsonResponse(input, allowErrorStatus) {
  const url = assertSafeUrl(input.url, input.allowHttp === true)
  await assertPublicHost(url, input.lookupImpl)
  const doFetch = input.fetchImpl ?? globalThis.fetch
  if (typeof doFetch !== 'function') throw new FetchGuardError('fetch-unavailable', 'request.url', 'this runtime has no fetch')

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(new Error('timeout')), input.timeoutMs ?? 8000)
  const forwardAbort = () => controller.abort()
  if (input.signal !== undefined) {
    if (input.signal.aborted) controller.abort()
    else input.signal.addEventListener('abort', forwardAbort, { once: true })
  }
  try {
    const headers = { accept: 'application/json', ...(input.headers ?? {}) }
    if (input.body !== undefined && headers['content-type'] === undefined && headers['Content-Type'] === undefined) {
      headers['content-type'] = 'application/json'
    }
    const response = await doFetch(url.href, {
      method: input.method ?? 'GET',
      headers,
      body: input.body,
      redirect: 'manual',
      signal: controller.signal,
    })
    if (response.status >= 300 && response.status < 400) {
      throw new FetchGuardError('redirect', 'request.url', 'redirects are not followed')
    }
    if (!allowErrorStatus && !response.ok) throw new FetchGuardError('http-error', 'request.url', `upstream returned HTTP ${response.status}`)
    const mediaType = (response.headers.get('content-type') ?? '').toLowerCase()
    const jsonMediaType = mediaType.includes('json') || (input.allowTextJson === true && mediaType.includes('text/plain'))
    if (!jsonMediaType) throw new FetchGuardError('not-json', 'request.url', 'response is not JSON')
    const text = await readCapped(response, input.maxBytes ?? 262_144, controller)
    try {
      return { status: response.status, json: JSON.parse(text) }
    } catch {
      throw new FetchGuardError('invalid-json', 'request.url', 'response is not valid JSON')
    }
  } catch (error) {
    if (error instanceof FetchGuardError) throw error
    if (controller.signal.aborted) {
      const reason = controller.signal.reason
      if (reason instanceof Error && reason.message === 'timeout') {
        throw new FetchGuardError('timeout', 'request.url', 'request timed out')
      }
      if (reason instanceof Error && reason.message === 'size') {
        throw new FetchGuardError('response-too-large', 'request.url', 'response exceeds the size cap')
      }
      throw new FetchGuardError('aborted', 'request.url', 'request was cancelled')
    }
    throw new FetchGuardError('network', 'request.url', 'request failed')
  } finally {
    clearTimeout(timer)
    if (input.signal !== undefined) input.signal.removeEventListener('abort', forwardAbort)
  }
}

/**
 * Perform one guarded JSON request.
 * @param {{url: string, method?: string, headers?: Record<string,string>, body?: string, timeoutMs?: number, maxBytes?: number, allowHttp?: boolean, allowTextJson?: boolean, signal?: AbortSignal}} input
 * @returns {Promise<unknown>} decoded JSON.
 */
export async function safeFetchJson(input) {
  const { json } = await readJsonResponse(input, false)
  return json
}

/**
 * Perform one guarded JSON request and keep the HTTP status, decoding a JSON
 * error body instead of throwing on 4xx/5xx. Signed APIs use this to read
 * their own error envelope before mapping it to a stable failure.
 * @param {{url: string, method?: string, headers?: Record<string,string>, body?: string, timeoutMs?: number, maxBytes?: number, allowHttp?: boolean, allowTextJson?: boolean, signal?: AbortSignal}} input
 * @returns {Promise<{status: number, json: unknown}>}
 */
export async function safeFetchJsonWithStatus(input) {
  return readJsonResponse(input, true)
}
