/** Materialize one stored platform descriptor into the runtime contract. */
import { createHash } from 'node:crypto'
import { probeDef, readGroup } from '../core/read.ts'

/**
 * @param {import('./types.ts').Platform} platform
 * @returns {import('./types.ts').PlatformRuntime}
 */
export function createPlatformRuntime(platform) {
  const params = Array.isArray(platform.params) ? platform.params : []
  return {
    id: platform.id,
    label: platform.label,
    builtin: platform.builtin === true,
    ...(typeof platform.preset === 'string' && platform.preset !== '' ? { preset: platform.preset } : {}),
    params,
    sourceKey(def) {
      if (def?.live !== undefined) return 'live'
      return `script:${createHash('sha256').update(String(def?.script ?? '')).digest('hex')}`
    },
    read(defs, env, signal) {
      return readGroup(defs, platform, env, signal)
    },
    probe(def, env, signal) {
      return probeDef(def, platform, env, signal)
    },
    async statusHook(env) {
      for (const param of params) {
        if (param.type === 'secret') {
          let value
          try {
            value = await env.resolveCredential?.(param.ref)
          } catch {
            value = undefined
          }
          if (typeof value !== 'string' || value === '') return 'missing-credentials'
        }
        if (param.type === 'env') {
          const value = (env?.processEnv ?? process.env)[param.env]
          if (value === undefined) return 'missing-credentials'
        }
      }
      return 'ready'
    },
  }
}
