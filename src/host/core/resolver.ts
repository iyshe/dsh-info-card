/** Per-wave platform parameter resolver: memoized, cross-platform, cycle-guarded. */
import { evaluateExpressionText } from './expression.eval.ts'
import { missingError } from './params.ts'

/**
 * @param {Map<string, import('../presets/types.ts').PlatformRuntime>} runtimesById
 * @param {Record<string, any>} env
 * @param {AbortSignal} [signal]
 */
export function createParamResolver(runtimesById, env, signal) {
  const cache = env.paramCache ?? (env.paramCache = new Map())
  const stack = new Set()

  function platformOf(id) {
    return runtimesById.get(id)
  }

  function paramOf(platformId, key) {
    const runtime = runtimesById.get(platformId)
    return runtime?.params?.find(param => param.key === key)
  }

  const api = {
    runtimes: runtimesById,
    platformOf,
    paramOf,
    hasPlatform(id) {
      return runtimesById.has(id)
    },
    async resolve(platformId, key) {
      const cacheKey = `${platformId}:${key}`
      if (cache.has(cacheKey)) return cache.get(cacheKey)
      if (stack.has(cacheKey)) {
        const error: any = new Error(`parameter cycle includes $${platformId}.${key}`)
        error.code = 'param-cycle'
        throw error
      }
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
      stack.add(cacheKey)
      try {
        let value
        if (param.type === 'text' || param.type === 'boolean' || param.type === 'select') {
          value = param.value
        } else if (param.type === 'secret') {
          const resolved = await env.resolveCredential?.(param.ref)
          if (typeof resolved !== 'string' || resolved === '') throw missingError('credential', param.ref ?? key)
          value = resolved
        } else if (param.type === 'env') {
          const resolved = (env.processEnv ?? process.env)[param.env]
          if (resolved === undefined) throw missingError('env', param.env ?? key)
          value = resolved
        } else if (param.type === 'expression') {
          if (typeof param.expression !== 'string') throw missingError('param', key)
          value = await evaluateExpressionText(param.expression, {
            resolver: api,
            env,
            signal,
            platformId,
            platform: runtime,
          })
        } else {
          const error: any = new Error(`unknown parameter type: ${String(param.type)}`)
          error.code = 'invalid-param'
          throw error
        }
        cache.set(cacheKey, value)
        return value
      } finally {
        stack.delete(cacheKey)
      }
    },
  }
  return api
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
