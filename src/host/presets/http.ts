/** Declarative HTTP platform: one descriptor materialized into a Preset. */
import { extractFields, finalizeMetric } from '../core/extract.ts'
import { safeFetchJson } from '../core/fetch-guard.ts'
import { blank, failed, unconfigured } from '../metric-result.ts'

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

/** Parameter context for one definition: platform-level values first, item-level fields override. */
export function platformContext(platform, def) {
  const context = {}
  for (const param of platform?.params ?? []) {
    if (param?.value !== undefined) context[param.key] = param.value
  }
  for (const [key, value] of Object.entries(def?.fields ?? {})) {
    if (value !== undefined) context[key] = value
  }
  return context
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
  const iface = (platform.interfaces ?? []).find(entry => entry.id === def.interface)
  if (iface === undefined) throw Object.assign(new Error(`unknown interface: ${String(def.interface)}`), { code: 'unknown-interface' })
  const values = platformContext(platform, def)
  const secret = await resolveSecret(platform, env)
  const auth = platform.auth ?? { type: 'none' }

  const target = new URL(platform.baseUrl)
  const path = renderText(iface.path, values)
  target.pathname = `${target.pathname.replace(/\/+$/, '')}${path}`
  if (iface.query !== undefined) {
    for (const [name, value] of Object.entries(iface.query)) {
      target.searchParams.set(name, renderText(value, values))
    }
  }
  if (auth.type === 'query') target.searchParams.set(auth.name, secret)

  const headers = {}
  for (const [name, value] of Object.entries(platform.headers ?? {})) headers[name.toLowerCase()] = renderText(value, values)
  Object.assign(headers, authHeaders(auth, secret))

  const body = iface.body === undefined ? undefined : JSON.stringify(renderValue(iface.body, values))
  return safeFetchJson({
    url: target.href,
    method: iface.method,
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

/** @param {Record<string, any>} platform @returns {import('./types.ts').Preset} */
export function createHttpPreset(platform) {
  return {
    id: platform.id,
    label: { en: platform.label, zh: platform.label },
    builtin: false,
    status: 'ready',
    platform,
    interfaces: (platform.interfaces ?? []).map(iface => ({
      id: iface.id,
      label: { en: iface.label, zh: iface.label },
      capability: 'http',
      status: 'ready',
      fields: iface.fields ?? [],
    })),
    sourceKey(def) {
      return `${def.interface}|${stable(platformContext(platform, def))}`
    },
    async read(defs, env, signal) {
      const at = Date.now()
      let raw
      try {
        raw = await buildRequest(platform, defs[0], env, signal)
      } catch (error: any) {
        if (error.code === 'missing-param' || error.code === 'missing-credential') {
          return unconfigured(defs, error.code, at)
        }
        return failed(defs, { code: error.code ?? 'request-failed', message: error.message ?? 'request failed' }, at)
      }
      const map = new Map()
      for (const def of defs) {
        try {
          map.set(def.id, finalizeMetric(def, extractFields(def, raw), at))
        } catch (error: any) {
          map.set(def.id, blank(def, 'error', at, {
            error: { code: error.code ?? 'invalid-path', message: error.message ?? 'extraction failed' },
          }))
        }
      }
      return map
    },
    async probe(def, env, signal) {
      const at = Date.now()
      try {
        const raw = await buildRequest(platform, def, env, signal)
        const shape = shapeOf(raw)
        if (def?.extract?.value === undefined) return { status: 'ok', shape }
        try {
          return { status: 'ok', shape, metric: finalizeMetric(def, extractFields(def, raw), at) }
        } catch (error: any) {
          return { status: 'error', shape, error: { code: error.code ?? 'invalid-path', message: error.message } }
        }
      } catch (error: any) {
        return {
          status: error.code === 'missing-param' || error.code === 'missing-credential' ? 'unconfigured' : 'error',
          error: { code: error.code ?? 'request-failed', message: error.message ?? 'request failed' },
        }
      }
    },
  }
}