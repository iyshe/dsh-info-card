/** Read a fetch group by executing user scripts in the host sandbox. */
import { resolverFor } from './resolver.ts'
import { runDefScript } from './script-context.ts'
import { blank, isUnconfiguredError, liveMetric, normalizeColor, okMetric, validateDisplayValue } from '../metric-result.ts'

function errorReason(error) {
  return { code: error?.code ?? 'script-error', message: error?.message ?? 'script failed' }
}

/**
 * Evaluate one fetch group's scripts and shape the snapshot metrics.
 * Defs with the same platform and exact value script share one evaluation.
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
  const valueCache = new Map()

  for (const def of defs) {
    if (def?.live !== undefined) {
      map.set(def.id, liveMetric(def, at))
      continue
    }
    const cacheKey = `${platform.id}|${String(def.script ?? '')}`
    let raw
    try {
      if (valueCache.has(cacheKey)) {
        const cached = valueCache.get(cacheKey)
        if (cached.ok === false) throw cached.error
        raw = cached.value
      } else {
        try {
          raw = await runDefScript({ def, kind: 'value', env, platform, resolver, signal })
          valueCache.set(cacheKey, { ok: true, value: raw })
        } catch (error) {
          valueCache.set(cacheKey, { ok: false, error })
          throw error
        }
      }
    } catch (error) {
      const status = isUnconfiguredError(error) ? 'unconfigured' : 'error'
      map.set(def.id, blank(def, status, at, {
        reason: error?.code,
        error: errorReason(error),
      }))
      continue
    }

    let value
    try {
      value = validateDisplayValue(def, raw)
    } catch (error) {
      map.set(def.id, blank(def, 'error', at, { reason: error?.code, error: errorReason(error) }))
      continue
    }

    let color
    if (typeof def.colorScript === 'string' && def.colorScript.trim() !== '') {
      try {
        const colorValue = await runDefScript({ def, kind: 'color', value, env, platform, resolver, signal })
        color = normalizeColor(colorValue)
      } catch {
        color = undefined
      }
    }
    map.set(def.id, okMetric(def, value, color, at))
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
