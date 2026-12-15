/** Per-wave platform parameter resolver: memoized, concurrent-safe, cross-platform, cycle-guarded. */
import { evaluateExpressionText } from './expression.eval.ts'
import { missingError } from './params.ts'

function cycleError(platformId, key) {
  const error: any = new Error(`parameter cycle includes $${platformId}.${key}`)
  error.code = 'param-cycle'
  return error
}

/**
 * @param {Map<string, import('../presets/types.ts').PlatformRuntime>} runtimesById
 * @param {Record<string, any>} env
 * @param {AbortSignal} [signal]
 */
export function createParamResolver(runtimesById, env, signal) {
  const cache = env.paramCache ?? (env.paramCache = new Map())
  // A parameter resolution in flight is shared by every concurrent caller.
  const inflight = new Map()
  // Dependency edges while parameters are being resolved. They let independent
  // callers await the same value while still detecting a real cycle across
  // evaluation chains (including cycles split across two top-level reads).
  const waits = new Map()

  function platformOf(id) {
    return runtimesById.get(id)
  }

  function paramOf(platformId, key) {
    const runtime = runtimesById.get(platformId)
    return runtime?.params?.find(param => param.key === key)
  }

  function hasPlatform(id) {
    return runtimesById.has(id)
  }

  function reaches(from, target) {
    if (from === target) return true
    const pending = [from]
    const seen = new Set()
    while (pending.length > 0) {
      const key = pending.pop()
      if (key === target) return true
      if (seen.has(key)) continue
      seen.add(key)
      for (const next of waits.get(key) ?? []) pending.push(next)
    }
    return false
  }

  function addWait(owner, target) {
    let edges = waits.get(owner)
    if (edges === undefined) {
      edges = new Set()
      waits.set(owner, edges)
    }
    edges.add(target)
  }

  function removeWait(owner, target) {
    const edges = waits.get(owner)
    if (edges === undefined) return
    edges.delete(target)
    if (edges.size === 0) waits.delete(owner)
  }

  /** Dependencies referenced by one parameter resolve under that parameter's key. */
  function resolverForParent(parentKey) {
    return {
      runtimes: runtimesById,
      platformOf,
      paramOf,
      hasPlatform,
      resolve: (platformId, key) => resolveParameter(platformId, key, parentKey),
    }
  }

  async function resolveValue(platformId, key, cacheKey) {
    const runtime = runtimesById.get(platformId)
    if (runtime === undefined) {
      const error: any = new Error(`unknown platform: ${platformId}`)
      error.code = 'unknown-platform'
      throw error
    }
    const param = (runtime.params ?? []).find(entry => entry.key === key)
    if (param === undefined) {
      const error: any = new Error(`unknown parameter: $${platformId}.${key}`)
      error.code = 'unknown-param'
      throw error
    }
    if (param.type === 'text' || param.type === 'boolean' || param.type === 'select') {
      return param.value
    }
    if (param.type === 'secret') {
      const resolved = await env.resolveCredential?.(param.ref)
      if (typeof resolved !== 'string' || resolved === '') throw missingError('credential', param.ref ?? key)
      return resolved
    }
    if (param.type === 'env') {
      const resolved = (env.processEnv ?? process.env)[param.env]
      if (resolved === undefined) throw missingError('env', param.env ?? key)
      return resolved
    }
    if (param.type === 'expression') {
      if (typeof param.expression !== 'string') throw missingError('param', key)
      return evaluateExpressionText(param.expression, {
        resolver: resolverForParent(cacheKey),
        env,
        signal,
        platformId,
        platform: runtime,
      })
    }
    const error: any = new Error(`unknown parameter type: ${String(param.type)}`)
    error.code = 'invalid-param'
    throw error
  }

  function startResolution(platformId, key, cacheKey) {
    let settle
    let fail
    const pending = new Promise((resolve, reject) => {
      settle = resolve
      fail = reject
    })
    inflight.set(cacheKey, pending)
    ;(async () => {
      try {
        const value = await resolveValue(platformId, key, cacheKey)
        cache.set(cacheKey, value)
        settle(value)
      } catch (error) {
        fail(error)
      } finally {
        if (inflight.get(cacheKey) === pending) inflight.delete(cacheKey)
      }
    })()
    return pending
  }

  async function resolveParameter(platformId, key, parentKey) {
    const cacheKey = `${platformId}:${key}`
    if (cache.has(cacheKey)) return cache.get(cacheKey)
    if (parentKey !== undefined) {
      if (parentKey === cacheKey || reaches(cacheKey, parentKey)) throw cycleError(platformId, key)
      addWait(parentKey, cacheKey)
    }
    try {
      let pending = inflight.get(cacheKey)
      if (pending === undefined) pending = startResolution(platformId, key, cacheKey)
      return parentKey === undefined ? pending : await pending
    } finally {
      if (parentKey !== undefined) removeWait(parentKey, cacheKey)
    }
  }

  return {
    runtimes: runtimesById,
    platformOf,
    paramOf,
    hasPlatform,
    async resolve(platformId, key) {
      return resolveParameter(platformId, key, undefined)
    },
  }
}

/**
 * One resolver per environment (refresh wave). Falls back to the host platform
 * when no runtime registry is attached (direct reads in tests).
 * @param {Record<string, any>} env
 * @param {Record<string, any>} platform
 * @param {AbortSignal} [signal]
 */
export function resolverFor(env, platform, signal) {
  if (env.paramResolver === undefined) {
    const runtimes = env.runtimesById instanceof Map
      ? env.runtimesById
      : new Map([[platform.id, platform]])
    env.paramResolver = createParamResolver(runtimes, env, signal)
  }
  return env.paramResolver
}
