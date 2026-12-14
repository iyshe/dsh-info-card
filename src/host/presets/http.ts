/** Declarative HTTP platform: the platform holds the connection, each metadata item its request. */
import { extractFields, finalizeMetric } from '../core/extract.ts'
import { safeFetchJson } from '../core/fetch-guard.ts'
import { blank, failed, linkMetrics, unconfigured } from '../metric-result.ts'

const TOKEN = /\{([A-Za-z_][A-Za-z0-9_]*)\}/g

function missingParam(name) {
  return Object.assign(new Error(`parameter is not configured: ${name}`), { code: 'missing-param' })
}

function renderText(template, values) {
  if (typeof template !== 'string') return template
  return template.replace(TOKEN, (match, name) => {
    if (!Object.prototype.hasOwnProperty.call(values, name)) throw missingParam(name)
    return String(values[name])
  })
}

function renderValue(value, values) {
  if (typeof value === 'string') return renderText(value, values)
  if (Array.isArray(value)) return value.map(entry => renderValue(entry, values))
  if (value !== null && typeof value === 'object') {
    const out = {}
    for (const [key, entry] of Object.entries(value)) out[key] = renderValue(entry, values)
    return out
  }
  return value
}

/** Parameter context for a metadata item: the platform's shared params only. */
export function platformContext(platform) {
  const context = {}
  for (const param of platform?.params ?? []) {
    if (param?.value !== undefined) context[param.key] = param.value
  }
  return context
}

/** @param {Record<string, any>} def @returns {Record<string, any>|undefined} */
function requestOf(def) {
  const request = def?.request
  return request !== null && typeof request === 'object' && !Array.isArray(request) ? request : undefined
}

function authHeaders(auth, secret) {
  if (auth.type === 'bearer') return { authorization: `Bearer ${secret}` }
  if (auth.type === 'header') return { [auth.name.toLowerCase()]: secret }
  if (auth.type === 'basic') return { authorization: `Basic ${Buffer.from(secret, 'utf8').toString('base64')}` }
  return {}
}

async function resolveSecret(platform, env) {
  const auth = platform.auth ?? { type: 'none' }
  if (auth.type === 'none') return undefined
  let secret
  try {
    secret = await env.resolveCredential?.(auth.secretRef)
  } catch {
    secret = undefined
  }
  if (typeof secret !== 'string' || secret === '') throw missingParam(auth.secretRef ?? 'credential')
  return secret
}

/** @param {Record<string, any>} platform @param {Record<string, any>} def @param {Record<string, any>} env @param {AbortSignal} [signal] */
async function buildRequest(platform, def, env, signal) {
  const request = requestOf(def)
  if (request === undefined) throw Object.assign(new Error('request definition is missing'), { code: 'missing-request' })
  const values = platformContext(platform)
  const secret = await resolveSecret(platform, env)
  const auth = platform.auth ?? { type: 'none' }

  const target = new URL(platform.baseUrl)
  target.pathname = `${target.pathname.replace(/\/+$/, '')}${renderText(request.path ?? '/', values)}`
  for (const [name, value] of Object.entries(request.query ?? {})) {
    target.searchParams.set(name, renderText(value, values))
  }
  if (auth.type === 'query') target.searchParams.set(auth.name, secret)

  const headers = {}
  for (const [name, value] of Object.entries(platform.headers ?? {})) headers[name.toLowerCase()] = renderText(value, values)
  Object.assign(headers, authHeaders(auth, secret))

  const body = request.body === undefined ? undefined : JSON.stringify(renderValue(request.body, values))
  return safeFetchJson({
    url: target.href,
    method: request.method ?? 'GET',
    headers,
    body,
    timeoutMs: env.fetchPolicy?.timeoutMs,
    maxBytes: env.fetchPolicy?.maxResponseBytes,
    allowHttp: env.fetchPolicy?.allowHttp,
    signal,
    fetchImpl: env.fetchImpl,
    lookupImpl: env.lookupImpl,
  })
}

function shapeOf(value, depth = 0) {
  if (depth > 4) return typeof value
  if (Array.isArray(value)) return value.length === 0 ? [] : [shapeOf(value[0], depth + 1)]
  if (value !== null && typeof value === 'object') {
    const out = {}
    for (const [key, entry] of Object.entries(value).slice(0, 40)) out[key] = shapeOf(entry, depth + 1)
    return out
  }
  return value === null ? 'null' : typeof value
}

function stable(value) {
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`
  if (value !== null && typeof value === 'object') {
    return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${stable(value[key])}`).join(',')}}`
  }
  return JSON.stringify(value)
}

/** A link item carries no request: it only points at a page. */
function isLink(def) {
  return def?.format?.kind === 'link'
}

/** Two items share a fetch only when their request definitions are identical. */
function requestKey(def) {
  if (isLink(def)) return `link:${def.link?.url ?? ''}`
  const request = requestOf(def) ?? {}
  return `http:${request.method ?? 'GET'}|${request.path ?? ''}|${stable(request.query ?? null)}|${stable(request.body ?? null)}`
}

/** @param {Record<string, any>} platform @returns {import('./types.ts').Preset} */
export function createHttpPreset(platform) {
  return {
    id: platform.id,
    label: { en: platform.label, zh: platform.label },
    builtin: false,
    kind: 'http',
    status: 'ready',
    platform,
    interfaces: [],
    sourceKey: requestKey,
    async read(defs, env, signal) {
      const at = Date.now()
      const links = defs.filter(isLink)
      const requests = defs.filter(def => !isLink(def))
      const map = new Map()
      if (links.length > 0) {
        for (const [id, metric] of linkMetrics(links, at, platform.baseUrl)) map.set(id, metric)
      }
      if (requests.length === 0) return map
      let raw
      try {
        raw = await buildRequest(platform, requests[0], env, signal)
      } catch (error) {
        if (error.code === 'missing-param' || error.code === 'missing-credential' || error.code === 'missing-request') {
          for (const [id, metric] of unconfigured(requests, error.code, at)) map.set(id, metric)
          return map
        }
        for (const [id, metric] of failed(requests, { code: error.code ?? 'request-failed', message: error.message ?? 'request failed' }, at)) map.set(id, metric)
        return map
      }
      for (const def of requests) {
        try {
          map.set(def.id, finalizeMetric(def, extractFields(def, raw), at))
        } catch (error) {
          map.set(def.id, blank(def, 'error', at, {
            error: { code: error.code ?? 'invalid-path', message: error.message ?? 'extraction failed' },
          }))
        }
      }
      return map
    },
    async probe(def, env, signal) {
      const at = Date.now()
      if (isLink(def)) return { status: 'ok' }
      try {
        const raw = await buildRequest(platform, def, env, signal)
        const shape = shapeOf(raw)
        if (def?.extract?.value === undefined) return { status: 'ok', shape }
        try {
          return { status: 'ok', shape, metric: finalizeMetric(def, extractFields(def, raw), at) }
        } catch (error) {
          return { status: 'error', shape, error: { code: error.code ?? 'invalid-path', message: error.message } }
        }
      } catch (error) {
        return {
          status: error.code === 'missing-param' || error.code === 'missing-credential' || error.code === 'missing-request'
            ? 'unconfigured'
            : 'error',
          error: { code: error.code ?? 'request-failed', message: error.message ?? 'request failed' },
        }
      }
    },
  }
}
