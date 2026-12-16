/** Runtime request helper for ctx.request(options). */
import { isKnownSigner, signers } from './functions.ts'
import { safeFetchJson } from './fetch-guard.ts'

const HEADER_NAME = /^[A-Za-z0-9!#$%&'*+.^_`|~-]{1,64}$/

function fail(code, field, message, unconfigured = false) {
  const error: any = new Error(message)
  error.code = code
  error.field = field
  if (unconfigured) error.unconfigured = true
  return error
}

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function scalarString(value) {
  if (typeof value === 'string') return value
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  if (typeof value === 'boolean') return String(value)
  return undefined
}

function stable(value) {
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`
  if (value !== null && typeof value === 'object') {
    return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${stable(value[key])}`).join(',')}}`
  }
  return JSON.stringify(value ?? null)
}

function parseOptions(options) {
  if (!isRecord(options)) throw fail('invalid-request', 'options', 'ctx.request needs an options object')
  const method = options.method === undefined ? 'GET' : String(options.method).toUpperCase()
  if (method !== 'GET' && method !== 'POST') throw fail('invalid-request', 'method', 'method must be GET or POST')
  if (typeof options.url !== 'string' || options.url.trim() === '') throw fail('invalid-request', 'url', 'url is required')
  let url
  try {
    url = new URL(options.url)
  } catch {
    throw fail('invalid-request', 'url', 'url is not valid')
  }
  if (url.username !== '' || url.password !== '') throw fail('invalid-request', 'url', 'url must not embed credentials')
  if (url.hash !== '') throw fail('invalid-request', 'url', 'url must not carry a fragment')
  if (options.headers !== undefined) {
    if (!isRecord(options.headers) || Object.keys(options.headers).length > 16) {
      throw fail('invalid-request', 'headers', 'headers must be an object with at most 16 entries')
    }
  }
  if (options.query !== undefined) {
    if (!isRecord(options.query) || Object.keys(options.query).length > 16) {
      throw fail('invalid-request', 'query', 'query must be an object with at most 16 entries')
    }
  }
  if (options.acceptTextJson !== undefined && typeof options.acceptTextJson !== 'boolean') {
    throw fail('invalid-request', 'acceptTextJson', 'acceptTextJson must be a boolean')
  }
  if (options.body !== undefined) {
    let encoded
    try { encoded = JSON.stringify(options.body) } catch { encoded = undefined }
    if (encoded === undefined || encoded.length > 8192) throw fail('invalid-request', 'body', 'the body is too large')
  }
  if (options.sign !== undefined && options.sign !== null) {
    if (!isRecord(options.sign) || typeof options.sign.scheme !== 'string' || !isKnownSigner(options.sign.scheme)) {
      throw fail('invalid-sign', 'sign', 'unknown signing scheme')
    }
    if (!isRecord(options.sign.credentials)) throw fail('invalid-sign', 'sign.credentials', 'credentials must be an object')
    if (options.sign.options !== undefined && !isRecord(options.sign.options)) {
      throw fail('invalid-sign', 'sign.options', 'sign options must be an object')
    }
  }
  return { method, url, options }
}

function buildRequest(parsed) {
  const { method, url, options } = parsed
  const headers: Record<string, string> = {}
  for (const [name, value] of Object.entries(options.headers ?? {})) {
    if (!HEADER_NAME.test(name)) throw fail('invalid-request', `headers.${name}`, 'header name is malformed')
    const text = scalarString(value)
    if (text === undefined) throw fail('invalid-request', `headers.${name}`, 'header value must be a scalar')
    headers[name.toLowerCase()] = text
  }
  for (const [name, value] of Object.entries(options.query ?? {})) {
    if (!HEADER_NAME.test(String(name))) throw fail('invalid-request', `query.${name}`, 'query name is malformed')
    const text = scalarString(value)
    if (text === undefined) throw fail('invalid-request', `query.${name}`, 'query value must be a scalar')
    url.searchParams.set(name, text)
  }
  let body
  if (options.body !== undefined) body = typeof options.body === 'string' ? options.body : JSON.stringify(options.body)
  return { url, method, headers, body }
}

function applySigner(request, sign) {
  if (sign === undefined || sign === null) return request
  const credentials: Record<string, string> = {}
  for (const [role, value] of Object.entries(sign.credentials ?? {})) {
    if (typeof value !== 'string' || value === '') {
      throw fail('missing-credentials', 'sign.credentials', 'the signer credentials are not configured', true)
    }
    credentials[role] = value
  }
  const signed = signers[sign.scheme](request, credentials, sign.options ?? {})
  for (const [name, value] of Object.entries(signed ?? {})) {
    if (String(name).startsWith('query:')) request.url.searchParams.set(String(name).slice('query:'.length), String(value))
    else request.headers[String(name).toLowerCase()] = String(value)
  }
  return request
}

/**
 * Build and perform one guarded request. Identical final requests share one
 * network fetch inside the current refresh wave (env.requestCache).
 */
export async function requestScript(env, options, signal) {
  const parsed = parseOptions(options)
  const request = applySigner(buildRequest(parsed), parsed.options.sign)
  const acceptTextJson = parsed.options.acceptTextJson === true
  const cache = env.requestCache instanceof Map ? env.requestCache : (env.requestCache = new Map())
  const key = `request:${request.method}|${request.url.href}|${stable(request.headers)}|${request.body ?? ''}|${acceptTextJson ? 'text-json' : 'json'}`
  if (cache.has(key)) return cache.get(key)
  const pending = safeFetchJson({
    url: request.url.href,
    method: request.method,
    headers: request.headers,
    body: request.body,
    timeoutMs: env.fetchPolicy?.timeoutMs,
    maxBytes: env.fetchPolicy?.maxResponseBytes,
    allowHttp: env.fetchPolicy?.allowHttp,
    allowTextJson: acceptTextJson,
    signal,
    fetchImpl: env.fetchImpl,
    lookupImpl: env.lookupImpl,
  })
  cache.set(key, pending)
  return pending
}
