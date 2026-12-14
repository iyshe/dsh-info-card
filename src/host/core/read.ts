/** Read a fetch group: expressions, requests, links — using the per-wave parameter resolver. */
import { extractFields, finalizeMetric } from './extract.ts'
import { evaluateExpressionText } from './expression.eval.ts'
import { resolverFor } from './resolver.ts'
import { blank, failed, linkMetrics, unconfigured } from '../metric-result.ts'
import { applySign, buildRequest, collectParams, requestOf } from './request.ts'
import { safeFetchJson } from './fetch-guard.ts'

function toFields(result) {
  if (result !== null && typeof result === 'object' && !Array.isArray(result)) return result
  return { value: result }
}

function errorReason(error) {
  return { code: error?.code ?? 'expression-failed', message: error?.message ?? 'expression evaluation failed' }
}

function isUnconfigured(error) {
  if (error?.unconfigured === true) return true
  return ['missing-param', 'missing-env', 'missing-credential', 'unknown-param', 'unknown-platform', 'unknown-arg', 'missing-arg'].includes(error?.code)
}

/**
 * @param {Array<Record<string, any>>} defs
 * @param {Record<string, any>} platform
 * @param {Record<string, any>} env
 * @param {AbortSignal} [signal]
 * @returns {Promise<Map<string, any>>}
 */
export async function readGroup(defs, platform, env, signal) {
  const at = Date.now()
  const map = new Map()
  if (defs.length === 0) return map
  const resolver = resolverFor(env, platform, signal)

  const links = defs.filter(def => def?.format?.kind === 'link')
  if (links.length > 0) {
    for (const [id, metric] of linkMetrics(links, at, '')) map.set(id, metric)
  }

  // Expressions: identical expressions on the same platform share one result
  // per refresh wave (including volatile calls).
  const expressionCache = env.exprCache ?? (env.exprCache = new Map())
  const ctx = { resolver, env, signal, platformId: platform.id, platform }
  for (const def of defs) {
    if (def?.format?.kind === 'link') continue
    const value = def?.value
    if (value?.kind !== 'expression') continue
    try {
      const key = `${platform.id}|${value.expression}`
      let result
      if (expressionCache.has(key)) {
        result = expressionCache.get(key)
      } else {
        result = await evaluateExpressionText(value.expression, ctx)
        expressionCache.set(key, result)
      }
      map.set(def.id, finalizeMetric(def, toFields(result), at))
    } catch (error) {
      map.set(def.id, blank(def, isUnconfigured(error) ? 'unconfigured' : 'error', at, {
        reason: error?.code,
        error: errorReason(error),
      }))
    }
  }

  const requestDefs = defs.filter(def => def?.format?.kind !== 'link' && requestOf(def) !== undefined)
  if (requestDefs.length > 0) {
    try {
      const values: Record<string, any> = {}
      const needed = new Set<string>()
      for (const def of requestDefs) {
        for (const key of collectParams(def)) needed.add(key)
      }
      for (const key of needed) values[key] = await resolver.resolve(platform.id, key)
      const request = applySign(requestDefs[0], buildRequest(requestDefs[0], values, { allowHttp: env.fetchPolicy?.allowHttp === true }), values)
      const raw = await safeFetchJson({
        url: request.url.href,
        method: request.method,
        headers: request.headers,
        body: request.body,
        timeoutMs: env.fetchPolicy?.timeoutMs,
        maxBytes: env.fetchPolicy?.maxResponseBytes,
        allowHttp: env.fetchPolicy?.allowHttp,
        allowTextJson: requestDefs[0]?.value?.acceptTextJson === true,
        signal,
        fetchImpl: env.fetchImpl,
        lookupImpl: env.lookupImpl,
      })
      for (const entry of requestDefs) {
        try {
          map.set(entry.id, finalizeMetric(entry, extractFields(entry, raw), at))
        } catch (error) {
          map.set(entry.id, blank(entry, 'error', at, { error: errorReason(error) }))
        }
      }
    } catch (error) {
      if (isUnconfigured(error)) {
        for (const [id, metric] of unconfigured(requestDefs, error?.code ?? 'missing-param', at)) map.set(id, metric)
      } else {
        for (const [id, metric] of failed(requestDefs, errorReason(error), at)) map.set(id, metric)
      }
    }
  }

  for (const def of defs) {
    if (def?.format?.kind === 'link') continue
    const value = def?.value
    if (value?.kind === 'expression' || value?.kind === 'request') continue
    map.set(def.id, blank(def, 'unconfigured', at, { reason: 'missing-value' }))
  }
  return map
}

/**
 * Test one definition through the same path a refresh uses.
 * @param {Record<string, any>} def
 * @param {Record<string, any>} platform
 * @param {Record<string, any>} env
 * @param {AbortSignal} [signal]
 */
export async function probeDef(def, platform, env, signal) {
  const metrics = await readGroup([def], platform, env, signal)
  const metric = metrics.get(def.id)
  if (metric === undefined) {
    return { status: 'error', error: { code: 'probe-failed', message: 'the definition produced no value' } }
  }
  return {
    status: metric.status === 'ok' ? 'ok' : metric.status === 'unconfigured' ? 'unconfigured' : 'error',
    metric,
    error: metric.error,
  }
}
