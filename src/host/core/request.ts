/** Request construction, signing and fetch-group keys for request-backed metadata. */
import { renderValue } from './params.ts'
import { isKnownSigner, signers } from './functions.ts'

const HEADER_NAME = /^[A-Za-z0-9!#$%&'*+.^_`|~-]{1,64}$/
const TOKEN = /\{(param|env):([A-Za-z_][A-Za-z0-9_]*)\}/g

function walkTokens(value: any, out: Set<string>) {
  if (typeof value === 'string') {
    for (const match of value.matchAll(TOKEN)) {
      if (match[1] === 'param') out.add(match[2])
    }
    return
  }
  if (Array.isArray(value)) {
    for (const entry of value) walkTokens(entry, out)
    return
  }
  if (value !== null && typeof value === 'object') {
    for (const entry of Object.values(value)) walkTokens(entry, out)
  }
}

/**
 * Every platform parameter a definition mentions, including signer credential
 * roles and options, so only the needed parameters are evaluated.
 * @param {Record<string, any>} def
 * @returns {string[]}
 */
export function collectParams(def: any) {
  const out = new Set<string>()
  const value = def?.value
  if (value?.kind === 'request') {
    walkTokens(value.url, out)
    walkTokens(value.headers, out)
    walkTokens(value.query, out)
    walkTokens(value.body, out)
  }
  for (const key of Object.values(def?.sign?.credentials ?? {})) out.add(String(key))
  walkTokens(def?.sign?.options, out)
  return [...out]
}

function fail(code, message, extra = {}) {
  const error: any = new Error(message)
  error.code = code
  Object.assign(error, extra)
  return error
}

export function stable(value: any) {
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`
  if (value !== null && typeof value === 'object') {
    return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${stable(value[key])}`).join(',')}}`
  }
  return JSON.stringify(value ?? null)
}

/**
 * The declarative request of one definition, before template substitution.
 * @param {Record<string, any>} def
 */
export function requestOf(def: any) {
  const value = def?.value
  return value !== null && typeof value === 'object' && value.kind === 'request' ? value : undefined
}

/**
 * Resolve one request. Throws `missing-param`/`missing-env` for unresolved
 * placeholders and `invalid-url` for a non-http(s) target.
 * @param {Record<string, any>} def
 * @param {Record<string, any>} values
 * @param {{ allowHttp?: boolean }} [options]
 */
export function buildRequest(def: any, values: any, options: any = {}) {
  const request = requestOf(def)
  if (request === undefined) throw fail('missing-request', 'this metadata item carries no request')
  const urlText = renderValue(request.url ?? '', values)
  if (typeof urlText !== 'string' || urlText.trim() === '') throw fail('invalid-url', 'the request URL is empty')
  let url
  try {
    url = new URL(urlText)
  } catch {
    throw fail('invalid-url', 'the request URL is invalid')
  }
  if (url.username !== '' || url.password !== '') throw fail('invalid-url', 'the request URL must not embed credentials')
  if (url.protocol !== 'https:' && !(options.allowHttp === true && url.protocol === 'http:')) {
    throw fail('insecure-url', 'the request URL must use https')
  }
  if (request.query !== undefined && request.query !== null) {
    const query = renderValue(request.query, values)
    for (const [name, value] of Object.entries(query ?? {})) {
      if (!HEADER_NAME.test(name)) throw fail('invalid-query', `query name is malformed: ${name}`)
      url.searchParams.set(name, String(value))
    }
  }
  const headers: Record<string, string> = {}
  for (const [name, value] of Object.entries(renderValue(request.headers ?? {}, values) ?? {})) {
    const lower = name.toLowerCase()
    if (!HEADER_NAME.test(lower)) throw fail('invalid-header', `header name is malformed: ${name}`)
    headers[lower] = String(value)
  }
  let body
  if (request.body !== undefined) {
    const rendered = renderValue(request.body, values)
    body = typeof rendered === 'string' ? rendered : JSON.stringify(rendered)
  }
  return { url, method: String(request.method ?? 'GET').toUpperCase(), headers, body }
}

/**
 * Apply the optional request signer. Credentials are resolved from platform
 * parameter values; the signer sees the fully resolved request.
 * @param {Record<string, any>} def
 * @param {{ url: URL, method: string, headers: Record<string, string>, body?: string }} request
 * @param {Record<string, any>} values
 */
export function applySign(def: any, request: any, values: any) {
  const sign = def?.sign
  if (sign === undefined || sign === null) return request
  if (typeof sign.scheme !== 'string' || !isKnownSigner(sign.scheme)) {
    throw fail('unknown-signer', `unknown signing scheme: ${String(sign.scheme)}`, { unconfigured: false })
  }
  const credentials: Record<string, string> = {}
  for (const [role, paramKey] of Object.entries(sign.credentials ?? {})) {
    const value = values[String(paramKey)]
    if (typeof value !== 'string' || value === '') {
      throw fail('missing-credentials', 'the signer credentials are not configured', { unconfigured: true })
    }
    credentials[role] = value
  }
  const options = renderValue(sign.options ?? {}, values)
  const signed = signers[sign.scheme](request, credentials, options)
  for (const [name, value] of Object.entries(signed ?? {})) {
    if (name.startsWith('query:')) {
      request.url.searchParams.set(name.slice('query:'.length), String(value))
    } else {
      request.headers[name.toLowerCase()] = String(value)
    }
  }
  return request
}

/** @param {Record<string, any>} def @param {Record<string, any>} values */
export function requestKey(def: any, values: any) {
  const request = requestOf(def)
  if (request === undefined) {
    if (def?.value?.kind === 'expression') return `expr:${def.value.expression}`
    if (def?.format?.kind === 'link') return `link:${def.link?.url ?? ''}`
    return 'unknown'
  }
  const urlText = renderValue(request.url ?? '', values ?? {}, { loose: true })
  const headers = renderValue(request.headers ?? {}, values ?? {}, { loose: true })
  const body = request.body === undefined ? undefined : renderValue(request.body, values ?? {}, { loose: true })
  const media = request.acceptTextJson === true ? 'text-json' : 'json'
  return `req:${String(request.method ?? 'GET').toUpperCase()}|${urlText}|${stable(headers)}|${stable(body)}|${def?.sign?.scheme ?? ''}|${media}`
}
