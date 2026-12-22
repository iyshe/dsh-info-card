/** Child-process entry for Node-mode value and color scripts. */
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { NODE_LOADER_FILENAME } from './core/node-loader.ts'
import { formatHelper } from './core/script-format-helpers.ts'
import {
  createGuestRegex,
  guestBoolean,
  guestError,
  guestExtract,
  guestMaybeNumber,
  guestNumber,
  guestText,
} from './core/script-guest-utils.ts'

type PendingCall = {
  resolve: (value: any) => void
  reject: (error: any) => void
}

const pending = new Map<number, PendingCall>()
let nextCall = 1
let settled = false

function send(message: any): Promise<void> {
  return new Promise((resolve, reject) => {
    const send = (process as any).send
    if (typeof send !== 'function') {
      reject(guestError('script-error', 'the Node runner has no IPC channel'))
      return
    }
    try {
      send.call(process, message, (error: any) => {
        if (error) reject(error)
        else resolve()
      })
    } catch (error) {
      reject(error)
    }
  })
}

function callHost(capability: string, args: unknown[]) {
  return new Promise((resolve, reject) => {
    const id = nextCall
    nextCall += 1
    pending.set(id, { resolve, reject })
    send({ type: 'call', id, capability, args }).catch(error => {
      if (pending.delete(id)) reject(error)
    })
  })
}

function serializeError(error: any) {
  const name = typeof error?.name === 'string' && error.name !== '' ? error.name : 'Error'
  let code = typeof error?.code === 'string' && error.code !== ''
    ? error.code
    : name !== 'Error'
      ? name
      : 'script-error'
  const text = error?.message === undefined || error?.message === null ? String(error) : String(error.message)
  return {
    name,
    code,
    message: text.length > 2000 ? `${text.slice(0, 2000)}…` : text,
    ...(typeof error?.field === 'string' ? { field: error.field } : {}),
    ...(error?.unconfigured === true ? { unconfigured: true } : {}),
  }
}

function restoreError(info: any) {
  const error: any = new Error(typeof info?.message === 'string' ? info.message : 'script failed')
  if (typeof info?.name === 'string') error.name = info.name
  if (typeof info?.code === 'string') error.code = info.code
  if (typeof info?.field === 'string') error.field = info.field
  if (info?.unconfigured === true) error.unconfigured = true
  return error
}

function invalidScript(message: string) {
  return guestError('invalid-script', message)
}

function compileForValidation(source: string) {
  let fn: any
  try {
    fn = new Function(`return (${source}\n);`)()
  } catch (error: any) {
    throw invalidScript(error?.message ?? 'invalid JavaScript')
  }
  if (typeof fn !== 'function') throw invalidScript('the script must be a JavaScript function expression')
  return fn
}

function makeProxy(handler: ProxyHandler<Record<string, any>>) {
  return new Proxy(Object.create(null), handler)
}

function putPath(root: Record<string, any>, path: string, value: unknown) {
  const segments = path.split('.')
  let current = root
  for (let index = 0; index < segments.length - 1; index += 1) {
    const key = segments[index]
    if (current[key] === null || typeof current[key] !== 'object') current[key] = {}
    current = current[key]
  }
  current[segments[segments.length - 1]] = value
}

function createRemoteContext(payload: any) {
  const model = payload.host ?? {}
  const paramKeys = model.paramKeys !== null && typeof model.paramKeys === 'object' ? model.paramKeys : {}
  const platformIds = new Set(Array.isArray(model.platformIds) ? model.platformIds : [])
  const systemFields = new Set(Array.isArray(model.systemFields) ? model.systemFields : [])
  const env = payload.env !== null && typeof payload.env === 'object' ? payload.env : {}
  const paramsCache = new Map<string, any>()

  const paramsOf = (platformId: string) => {
    if (paramsCache.has(platformId)) return paramsCache.get(platformId)
    const keys = Array.isArray(paramKeys[platformId]) ? paramKeys[platformId] : []
    const proxy = makeProxy({
      get(_target, key) {
        if (typeof key !== 'string' || !keys.includes(key)) return undefined
        return callHost('param', [platformId, key])
      },
    })
    paramsCache.set(platformId, proxy)
    return proxy
  }

  const util: Record<string, any> = {}
  const integration: Record<string, any> = {}
  const ctx: Record<string, any> = {
    params: paramsOf(model.platformId),
    platforms: makeProxy({
      get(_target, id) {
        if (typeof id !== 'string' || !platformIds.has(id)) return undefined
        return { params: paramsOf(id) }
      },
    }),
    env: makeProxy({
      get(_target, name) {
        if (typeof name !== 'string' || !Object.prototype.hasOwnProperty.call(env, name)) return undefined
        return env[name]
      },
    }),
    system: makeProxy({
      get(_target, name) {
        if (typeof name !== 'string' || !systemFields.has(name)) return undefined
        return callHost('system', [name])
      },
    }),
    request: (options: unknown) => callHost('request', [options === null || options === undefined ? {} : options]),
    util,
    integration,
  }

  const functionPaths = model.functionPaths !== null && typeof model.functionPaths === 'object' ? model.functionPaths : {}
  for (const [id, path] of Object.entries(functionPaths)) {
    if (typeof path !== 'string' || path === '') continue
    putPath(ctx, path, (...args: unknown[]) => callHost('call', [id, args]))
  }

  util.format = {
    currency: (value: unknown, symbol?: unknown) => formatHelper('currency', [value, symbol]),
    compact: (value: unknown) => formatHelper('compact', [value]),
    percent: (value: unknown, decimals?: unknown) => formatHelper('percent', [value, decimals]),
    template: (template: unknown, fields?: unknown) => formatHelper('template', [template, fields]),
  }
  util.error = guestError
  util.maybeNumber = guestMaybeNumber
  util.number = guestNumber
  util.text = guestText
  util.boolean = guestBoolean
  util.extract = guestExtract
  util.regex = createGuestRegex()
  util.requireParam = async (name: string) => {
    const value = await (ctx.params as any)[name]
    if (value === undefined) throw guestError('missing-param', `parameter is not configured: ${name}`)
    return value
  }
  util.requireEnv = (name: string) => {
    const value = env[name]
    if (value === undefined) throw guestError('missing-env', `environment variable is not set: ${name}`)
    return value
  }
  return ctx
}

function createNodeCapability(requireFromModuleDir: any, importFromModuleDir: any) {
  return new Proxy(Object.create(null), {
    get(_target, property) {
      if (property === 'require') return requireFromModuleDir
      if (property === 'import') return importFromModuleDir
      if (property === 'then') return undefined
      return (globalThis as any)[property]
    },
    has(_target, property) {
      return property === 'require' || property === 'import' || property in globalThis
    },
    ownKeys() {
      return [...new Set(['require', 'import', ...Reflect.ownKeys(globalThis)])]
    },
    getOwnPropertyDescriptor(_target, property) {
      if (property === 'require' || property === 'import') {
        return { configurable: true, enumerable: true, value: property === 'require' ? requireFromModuleDir : importFromModuleDir }
      }
      const descriptor = Reflect.getOwnPropertyDescriptor(globalThis, property)
      return descriptor === undefined ? undefined : { ...descriptor, configurable: true }
    },
  })
}

async function handleRun(payload: any) {
  if (payload?.action === 'validate') {
    try {
      compileForValidation(String(payload.source ?? ''))
      await finish({ type: 'done', ok: true, value: true })
    } catch (error) {
      await finish({ type: 'done', ok: false, error: serializeError(error) })
    }
    return
  }
  try {
    const moduleDir = typeof payload?.moduleDir === 'string' ? payload.moduleDir : process.cwd()
    const loaderUrl = pathToFileURL(join(moduleDir, NODE_LOADER_FILENAME)).href
    const loader: any = await import(loaderUrl)
    let fn: any
    try {
      fn = loader.compileUserFunction(String(payload.source ?? ''))
    } catch (error: any) {
      throw invalidScript(error?.message ?? 'invalid JavaScript')
    }
    if (typeof fn !== 'function') throw invalidScript('the script must be a JavaScript function expression')
    const ctx = createRemoteContext(payload)
    const node = createNodeCapability(loader.requireFromModuleDir, loader.importFromModuleDir)
    const result = payload.kind === 'color'
      ? await fn(payload.value, ctx, node)
      : await fn(ctx, node)
    await finish({ type: 'done', ok: true, value: result })
  } catch (error) {
    await finish({ type: 'done', ok: false, error: serializeError(error) })
  }
}

async function finish(message: any) {
  if (settled) return
  settled = true
  try {
    await send(message)
  } catch (error) {
    if (message?.ok === true) {
      try { await send({ type: 'done', ok: false, error: serializeError(error) }) } catch { /* channel is gone */ }
    }
  } finally {
    process.exit(0)
  }
}

process.on('message', (message: any) => {
  if (message?.type === 'reply') {
    const pendingCall = pending.get(message.id)
    if (pendingCall === undefined) return
    pending.delete(message.id)
    if (message.ok === true) pendingCall.resolve(message.value)
    else pendingCall.reject(restoreError(message.error))
    return
  }
  if (message?.type === 'run') void handleRun(message.payload)
})

process.on('uncaughtException', error => {
  if (!settled) void finish({ type: 'done', ok: false, error: serializeError(error) })
})
process.on('unhandledRejection', error => {
  if (!settled) void finish({ type: 'done', ok: false, error: serializeError(error) })
})
process.on('disconnect', () => {
  process.exit(0)
})
