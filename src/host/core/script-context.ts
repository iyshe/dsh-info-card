/** Build the ctx bridge passed to user scripts. */
import { functionSpec, invokeFunction, normalizeArgs } from './functions.ts'
import { FUNCTION_API_PATHS } from './function-api.ts'
import { isAssignable } from './expression.ts'
import { formatCompact, formatCurrency, formatPercent, toNumber } from './format.ts'
import { requestScript } from './script-request.ts'
import { runScript } from './script-runtime.ts'

export const SYSTEM_FIELD_KEYS = [
  'ip',
  'location',
  'hostname',
  'localIp',
  'os',
  'timezone',
  'version',
  'profile',
  'home',
  'uptime',
  'memory',
  'cpuUsage',
  'memoryUsage',
  'node',
  'electron',
  'locale',
]

const observedDeps = new Map<string, Map<string, Set<string>>>()
let dependencyVersion = 0

/** Runtime-observed owner→platform parameter references. */
export function observedDependencyMap() {
  return observedDeps
}

export function dependencyRevision() {
  return dependencyVersion
}

export function forgetObservedDependencies(owner: string) {
  if (observedDeps.delete(owner)) dependencyVersion += 1
}

export function clearObservedDependencies() {
  if (observedDeps.size > 0) {
    observedDeps.clear()
    dependencyVersion += 1
  }
}

function fail(code, field, message, unconfigured = false) {
  const error: any = new Error(message)
  error.code = code
  error.field = field
  if (unconfigured) error.unconfigured = true
  return error
}

function recordDependency(owner, platformId, key) {
  let byKey = observedDeps.get(owner)
  if (byKey === undefined) {
    byKey = new Map()
    observedDeps.set(owner, byKey)
  }
  let keys = byKey.get(platformId)
  if (keys === undefined) {
    keys = new Set()
    byKey.set(platformId, keys)
  }
  if (!keys.has(key)) {
    keys.add(key)
    dependencyVersion += 1
  }
}

function scalarType(value) {
  if (value === null) return 'null'
  if (typeof value === 'number') return Number.isFinite(value) ? 'number' : 'invalid'
  if (typeof value === 'string') return 'text'
  if (typeof value === 'boolean') return 'boolean'
  if (typeof value === 'object') return 'record'
  return 'any'
}

function validateCallArgs(spec, args) {
  const inputs = spec.inputs ?? []
  const restIndex = inputs.findIndex(input => input.rest === true)
  if (restIndex < 0 && args.length > inputs.length) {
    throw fail('invalid-args', 'args', 'too many arguments')
  }
  const normalized = normalizeArgs(spec, args)
  const check = (value, input) => {
    const actual = scalarType(value)
    if (!isAssignable(actual, input.type)) {
      throw fail('invalid-arg-type', input.name, `${input.name} expects ${typeof input.type === 'string' ? input.type : 'a declared type'}`)
    }
  }
  for (const input of inputs) {
    if (input.rest === true) {
      const values = Array.isArray(normalized[input.name]) ? normalized[input.name] : []
      for (const value of values) check(value, input)
      continue
    }
    const value = normalized[input.name]
    if (value === undefined || (value === null && input.required === true && input.default === undefined)) {
      if (input.required === true && input.default === undefined) {
        throw fail('missing-arg', input.name, `missing argument: ${input.name}`, true)
      }
      continue
    }
    check(value, input)
  }
  return normalized
}

function formatHelper(kind, args) {
  const value = args[0]
  if (kind === 'currency') {
    const symbol = typeof args[1] === 'string' && args[1] !== '' ? args[1] : '¥'
    const formatted = formatCurrency(toNumber(value), symbol)
    if (formatted === undefined) throw fail('invalid-value', 'value', 'currency value must be numeric')
    return formatted
  }
  if (kind === 'compact') {
    const number = toNumber(value)
    if (number === undefined) throw fail('invalid-value', 'value', 'compact value must be numeric')
    return formatCompact(number)
  }
  if (kind === 'percent') {
    const number = toNumber(value)
    if (number === undefined) throw fail('invalid-value', 'value', 'percent value must be numeric')
    return formatPercent(number, typeof args[1] === 'number' ? args[1] : 0)
  }
  if (kind === 'template') {
    const template = typeof args[0] === 'string' ? args[0] : ''
    const fields = args[1] !== null && typeof args[1] === 'object' ? args[1] : {}
    if (!template.includes('{value}')) throw fail('invalid-format', 'template', 'template needs a {value} slot')
    const leftover = template.replace(/\{value\}/g, '').replace(/\{limit\}/g, '')
    if (leftover.includes('{') || leftover.includes('}') || template.length > 64) {
      throw fail('invalid-format', 'template', 'template has an unknown placeholder')
    }
    return template.replace(/\{(value|limit)\}/g, (_match, key) => {
      const entry = fields[key]
      if (entry === undefined || entry === null) throw fail('invalid-value', key, `template needs ${key}`)
      return String(entry)
    })
  }
  throw fail('invalid-format', 'kind', `unknown format helper: ${String(kind)}`)
}

/**
 * @param {{
 *   env: Record<string, any>,
 *   platform: any,
 *   resolver: { resolve: (platformId: string, key: string) => Promise<any> },
 *   owner: string,
 *   signal?: AbortSignal,
 * }} options
 */
export function createScriptHost({ env, platform, resolver, owner, signal }) {
  const runtimes = env?.runtimesById instanceof Map ? env.runtimesById : new Map([[platform.id, platform]])
  const platformIds = [...runtimes.keys()]
  const platformId = platform.id
  const processEnv = env?.processEnv ?? process.env

  const readParam = async (targetPlatformId, key, required = false) => {
    const runtime = runtimes.get(targetPlatformId)
    const param = (runtime?.params ?? []).find(entry => entry.key === key)
    if (runtime === undefined || param === undefined) {
      if (required) throw fail('missing-param', key, `missing parameter: ${targetPlatformId}.${key}`, true)
      return undefined
    }
    recordDependency(owner, targetPlatformId, key)
    return resolver.resolve(targetPlatformId, key)
  }

  const callFunction = async (name, rawArgs) => {
    const spec = functionSpec(name)
    if (spec === undefined) throw fail('unknown-function', 'name', `unknown function: ${String(name)}`)
    const args = Array.isArray(rawArgs) ? rawArgs : []
    const normalized = validateCallArgs(spec, args)
    const fnCache = env.fnCache instanceof Map ? env.fnCache : (env.fnCache = new Map())
    const cacheable = spec.volatile !== true
    const base = spec.cacheKey !== undefined ? spec.cacheKey(normalized) : JSON.stringify(normalized)
    const key = `fn:${spec.id}:${base}${spec.platformScoped === true ? `@${platformId}` : ''}`
    if (cacheable && fnCache.has(key)) return fnCache.get(key)
    const pending = (async () => {
      const ctx: Record<string, any> = { env, signal, platform, platformId, resolver }
      if (Array.isArray(spec.needsParams) && spec.needsParams.length > 0) {
        ctx.values = {}
        for (const paramKey of spec.needsParams) ctx.values[paramKey] = await readParam(platformId, paramKey, true)
      }
      return invokeFunction(spec.id, args, ctx)
    })()
    if (cacheable) fnCache.set(key, pending)
    try {
      return await pending
    } catch (error) {
      if (cacheable && fnCache.get(key) === pending) fnCache.delete(key)
      throw error
    }
  }

  const getSystem = async name => {
    const field = typeof name === 'string' ? name : ''
    if (field === 'ip') return callFunction('getIp', [])
    if (field === 'location') return callFunction('ipToLocation', [])
    if (field === 'locale') return env.locale
    if (field === 'cpuUsage') return callFunction('systemUsage', ['cpu'])
    if (field === 'memoryUsage') return callFunction('systemUsage', ['memory'])
    if (['hostname', 'localIp', 'os', 'timezone', 'version', 'profile', 'home', 'uptime', 'memory', 'node', 'electron'].includes(field)) {
      return callFunction('hostInfo', [field])
    }
    return undefined
  }

  return {
    platformId,
    platformIds,
    paramKeys: Object.fromEntries([...runtimes.entries()].map(([id, runtime]) => [
      id,
      (runtime?.params ?? []).map(param => param.key).filter(key => typeof key === 'string'),
    ])),
    systemFields: SYSTEM_FIELD_KEYS,
    functionPaths: FUNCTION_API_PATHS,
    getParam: async (targetPlatformId, key) => readParam(targetPlatformId, key, false),
    getEnv: name => processEnv[String(name)],
    getSystem,
    request: options => requestScript(env, options, signal),
    callFunction,
    format: (kind, args) => formatHelper(kind, Array.isArray(args) ? args : []),
  }
}

export async function runDefScript({ def, kind, value = undefined, env, platform, resolver, signal }) {
  const source = kind === 'color' ? def.colorScript : def.script
  const host = createScriptHost({ env, platform, resolver, owner: `def:${def.id}`, signal })
  return runScript({ source, kind, value, host, signal })
}

export async function runParamScript({ platform, param, env, resolver, signal }) {
  const host = createScriptHost({ env, platform, resolver, owner: `param:${platform.id}:${param.key}`, signal })
  return runScript({ source: param.script, kind: 'param', host, signal })
}
