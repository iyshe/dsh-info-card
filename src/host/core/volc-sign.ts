/**
 * Volcengine V4 request signing (HMAC-SHA256).
 *
 * The signer follows `volc-sdk-golang`'s `GetSignRequest`, which is what the
 * control plane verifies: a canonical request over the method, path, sorted
 * query, `content-type`/`host`/`x-content-sha256`/`x-date` and the payload hash,
 * a scope of `date/region/service/request`, and a four-step HMAC chain over the
 * Secret Access Key. It is pure: no clock, no I/O, no credentials store.
 *
 * Pinned by `tests/volc-sign.test.mjs` to two vectors produced by the SDK.
 */
import { createHash, createHmac } from 'node:crypto'

const DEFAULT_HOST = 'open.volcengineapi.com'
const SIGNED_HEADERS = 'content-type;host;x-content-sha256;x-date'
const CONTENT_TYPE = 'application/json'

/** `encodeURIComponent` leaves `!'()*` alone; Go's query encoder escapes them. */
function escapeQuery(value) {
  return encodeURIComponent(String(value))
    .replace(/!/g, '%21')
    .replace(/'/g, '%27')
    .replace(/\(/g, '%28')
    .replace(/\)/g, '%29')
    .replace(/\*/g, '%2A')
}

/**
 * Sorted, percent-encoded query string, as the SDK signs and sends it.
 * @param {Record<string, string>|Array<[string, string]>} [query]
 * @returns {string}
 */
export function canonicalQuery(query = {}) {
  const pairs = Array.isArray(query) ? query : Object.entries(query)
  return pairs
    .map(([name, value]) => [String(name), String(value)])
    .sort((left, right) => left[0] < right[0] ? -1 : left[0] > right[0] ? 1 : 0)
    .map(([name, value]) => `${escapeQuery(name)}=${escapeQuery(value)}`)
    .join('&')
}

function hex(input) {
  return Buffer.from(input).toString('hex')
}

function sha256Hex(input) {
  return hex(createHash('sha256').update(input).digest())
}

function hmac(key, input) {
  return createHmac('sha256', key).update(input).digest()
}

function xDateOf(now) {
  const date = now instanceof Date ? now : new Date(Number(now))
  if (!Number.isFinite(date.getTime())) throw new Error('x-date needs a valid Date')
  return date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z')
}

/**
 * Sign one control-plane request.
 *
 * @param {{ak: string, sk: string, region?: string, service?: string, method?: string, path?: string, query?: Record<string, string>|Array<[string, string]>, body?: string, host?: string, now?: Date|number}} input
 * @returns {Record<string, string>} `content-type`, `x-date`, `x-content-sha256` and `authorization`.
 */
export function signVolcRequest(input) {
  const ak = String(input.ak ?? '')
  const sk = String(input.sk ?? '')
  const region = String(input.region ?? 'cn-beijing')
  const service = String(input.service ?? 'ark')
  const method = String(input.method ?? 'POST').toUpperCase()
  const path = String(input.path ?? '/')
  const host = String(input.host ?? DEFAULT_HOST)
  const body = typeof input.body === 'string' ? input.body : ''
  const query = input.query ?? {}
  const xDate = xDateOf(input.now ?? new Date())
  const date = xDate.slice(0, 8)
  const contentSha = sha256Hex(body)

  const headers = [
    `content-type:${CONTENT_TYPE}\n`,
    `host:${host}\n`,
    `x-content-sha256:${contentSha}\n`,
    `x-date:${xDate}\n`,
  ].join('')
  const canonical = [method, path, canonicalQuery(query), headers, SIGNED_HEADERS, contentSha].join('\n')
  const scope = `${date}/${region}/${service}/request`
  const toSign = ['HMAC-SHA256', xDate, scope, sha256Hex(canonical)].join('\n')

  let key = hmac(Buffer.from(sk, 'utf8'), date)
  for (const part of [region, service, 'request']) key = hmac(key, part)
  const signature = hex(hmac(key, toSign))

  return {
    'content-type': CONTENT_TYPE,
    'x-date': xDate,
    'x-content-sha256': contentSha,
    authorization: `HMAC-SHA256 Credential=${ak}/${scope}, SignedHeaders=${SIGNED_HEADERS}, Signature=${signature}`,
  }
}
