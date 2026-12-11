/** Custom HTTP adapter: guarded JSON request, extraction paths and probe. */
import { extractFields, finalizeMetric } from '../core/extract.ts'
import { safeFetchJson } from '../core/fetch-guard.ts'
import { blank, failed, unconfigured } from '../metric-result.ts'

function authHeader(auth, secret) {
  if (auth.type === 'bearer') return { authorization: `Bearer ${secret}` }
  if (auth.type === 'header') return { [auth.name.toLowerCase()]: secret }
  if (auth.type === 'basic') return { authorization: `Basic ${Buffer.from(secret, 'utf8').toString('base64')}` }
  return {}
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

async function customRequest(def, env, signal) {
  const request = def.request ?? {}
  const auth = request.auth ?? { type: 'none' }
  let secret
  if (auth.type !== 'none') {
    try {
      secret = await env.resolveCredential?.(auth.ref)
    } catch {
      secret = undefined
    }
    if (typeof secret !== 'string' || secret === '') {
      const error: any = new Error('credential is not configured')
      error.code = 'missing-credential'
      throw error
    }
  }
  const headers = {}
  if (request.headers !== null && typeof request.headers === 'object') {
    for (const [name, value] of Object.entries(request.headers)) {
      if (typeof value === 'string') headers[name.toLowerCase()] = value
    }
  }
  Object.assign(headers, authHeader(auth, secret))
  let url = request.url
  if (auth.type === 'query') {
    const parsed = new URL(url)
    parsed.searchParams.set(auth.name, secret)
    url = parsed.href
  }
  return safeFetchJson({
    url,
    method: request.method ?? 'GET',
    headers,
    body: request.body === undefined ? undefined : JSON.stringify(request.body),
    timeoutMs: env.fetchPolicy?.timeoutMs,
    maxBytes: env.fetchPolicy?.maxResponseBytes,
    allowHttp: env.fetchPolicy?.allowHttp,
    signal,
  })
}

/** @type {import('./types.ts').Preset} */
export const custom = {
  id: 'custom',
  label: { en: 'Custom HTTP', zh: '自定义 HTTP' },
  status: 'ready',
  interfaces: [{
    id: 'http',
    label: { en: 'HTTP JSON', zh: 'HTTP JSON' },
    capability: 'custom',
    status: 'ready',
    fields: [],
  }],
  sourceKey(def) {
    const request = def.request ?? {}
    return JSON.stringify({
      url: request.url,
      method: request.method ?? 'GET',
      auth: request.auth ?? { type: 'none' },
      headers: request.headers ?? {},
      body: request.body ?? null,
    })
  },
  async read(defs, env, signal) {
    const at = Date.now()
    let raw
    try {
      raw = await customRequest(defs[0], env, signal)
    } catch (error: any) {
      if (error.code === 'missing-credential') return unconfigured(defs, 'missing-credential', at)
      return failed(defs, { code: error.code ?? 'request-failed', message: error.message ?? 'request failed' }, at)
    }
    const map = new Map()
    for (const def of defs) {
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
    let raw
    try {
      raw = await customRequest(def, env, signal)
    } catch (error) {
      return {
        status: error.code === 'missing-credential' ? 'unconfigured' : 'error',
        error: { code: error.code ?? 'request-failed', message: error.message ?? 'request failed' },
      }
    }
    const shape = shapeOf(raw)
    try {
      const metric = finalizeMetric(def, extractFields(def, raw), at)
      return { status: metric.status, metric, shape }
    } catch (error) {
      return { status: 'error', error: { code: error.code ?? 'invalid-path', message: error.message }, shape }
    }
  },
}