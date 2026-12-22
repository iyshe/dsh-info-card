/** Host-side manager for Node-mode value/color scripts. */
import { fork } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { NODE_LOADER_FILENAME, NODE_LOADER_SOURCE } from './node-loader.ts'
import { normalizeScriptSource } from './script-mode.ts'
import { NODE_SCRIPT_LIMITS, SCRIPT_LIMITS } from './script-limits.ts'

export type NodeScriptLimits = typeof NODE_SCRIPT_LIMITS

export interface RunNodeScriptOptions {
  source: unknown
  kind: 'value' | 'color'
  value?: unknown
  host: any
  signal?: AbortSignal
  limits?: Partial<NodeScriptLimits>
}

let active = 0
const waiters: Array<() => void> = []

function scriptError(code: string, message: string, extra: Record<string, unknown> = {}) {
  const error: any = new Error(message)
  error.code = code
  Object.assign(error, extra)
  return error
}

function truncateMessage(message: unknown) {
  const text = message === undefined || message === null ? '' : String(message)
  return text.length > 2000 ? `${text.slice(0, 2000)}…` : text
}

function abortedError() {
  return scriptError('aborted', 'the script was cancelled')
}

async function acquireNodeSlot(signal?: AbortSignal) {
  if (signal?.aborted === true) throw abortedError()
  if (active < NODE_SCRIPT_LIMITS.maxConcurrent) {
    active += 1
    return
  }
  await new Promise<void>((resolve, reject) => {
    const onAbort = () => {
      const index = waiters.indexOf(waiter)
      if (index >= 0) waiters.splice(index, 1)
      reject(abortedError())
    }
    const waiter = () => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }
    waiters.push(waiter)
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

function releaseNodeSlot() {
  const next = waiters.shift()
  if (next !== undefined) next()
  else active = Math.max(0, active - 1)
}

function defaultRunnerPath() {
  const here = fileURLToPath(import.meta.url)
  if (here.endsWith('.ts')) return fileURLToPath(new URL('../node-runner.ts', import.meta.url))
  return fileURLToPath(new URL('./node-runner.js', import.meta.url))
}

function prepareNodeModuleDir(moduleDir: string) {
  mkdirSync(moduleDir, { recursive: true })
  const file = join(moduleDir, NODE_LOADER_FILENAME)
  try {
    if (readFileSync(file, 'utf8') === NODE_LOADER_SOURCE) return
  } catch { /* create it below */ }
  writeFileSync(file, NODE_LOADER_SOURCE, 'utf8')
}

function serializeError(error: any) {
  const name = typeof error?.name === 'string' && error.name !== '' ? error.name : 'Error'
  const code = typeof error?.code === 'string' && error.code !== ''
    ? error.code
    : name !== 'Error'
      ? name
      : 'script-error'
  return {
    name,
    code,
    message: truncateMessage(error?.message ?? 'script failed'),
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

function resultSize(value: unknown) {
  if (typeof value === 'string') return Buffer.byteLength(value)
  if (value === undefined || value === null || typeof value !== 'object') return 0
  try {
    return Buffer.byteLength(JSON.stringify(value))
  } catch {
    return Number.POSITIVE_INFINITY
  }
}

async function invokeHost(host: any, capability: string, args: unknown[]) {
  if (host === null || host === undefined) {
    throw scriptError('unknown-capability', `the Node runtime requested ${capability} without a host bridge`)
  }
  const [first, second, third] = Array.isArray(args) ? args : []
  switch (capability) {
    case 'param':
      return host.getParam(first, second)
    case 'system':
      return host.getSystem(first)
    case 'request':
      return host.request(first)
    case 'call':
      return host.callFunction(first, Array.isArray(second) ? second : [])
    case 'format':
      return host.format(first, Array.isArray(second) ? second : [])
    default:
      throw scriptError('unknown-capability', `unknown Node runtime capability: ${String(capability)}`)
  }
}

function hostPayload(host: any) {
  return {
    platformId: host.platformId,
    platformIds: Array.isArray(host.platformIds) ? host.platformIds : [host.platformId],
    paramKeys: host.paramKeys ?? {},
    systemFields: Array.isArray(host.systemFields) ? host.systemFields : [],
    functionPaths: host.functionPaths ?? {},
  }
}

function nodeEnvironment(host: any, electron: boolean): Record<string, string> {
  const env: Record<string, string> = {}
  for (const [name, value] of Object.entries(process.env)) {
    if (typeof value === 'string') env[name] = value
  }
  for (const [name, value] of Object.entries(host?.getEnvSnapshot?.() ?? {})) {
    if (typeof value === 'string') env[name] = value
  }
  if (electron) env.ELECTRON_RUN_AS_NODE = '1'
  return env
}

async function runChild(payload: any, options: { host?: any; signal?: AbortSignal; limits: NodeScriptLimits }) {
  const { host, signal, limits } = options
  let child: any
  let finished = false
  let timer: ReturnType<typeof setTimeout> | undefined
  let onAbort: (() => void) | undefined
  let stderrTail = ''

  try {
    const runner = defaultRunnerPath()
    const electron = typeof (process.versions as any).electron === 'string'
    const execArgv = [`--max-old-space-size=${Math.max(16, Math.ceil(limits.memoryLimitBytes / (1024 * 1024)))}`]

    return await new Promise((resolve, reject) => {
      const fail = (error: any) => {
        if (finished) return
        finished = true
        if (timer !== undefined) clearTimeout(timer)
        if (onAbort !== undefined) signal?.removeEventListener('abort', onAbort)
        if (child !== undefined && child.exitCode === null && child.signalCode === null) {
          try { child.kill() } catch { /* ignore */ }
        }
        reject(error)
      }
      const succeed = (value: unknown) => {
        if (finished) return
        finished = true
        if (timer !== undefined) clearTimeout(timer)
        if (onAbort !== undefined) signal?.removeEventListener('abort', onAbort)
        if (child !== undefined && child.exitCode === null && child.signalCode === null) {
          try { child.kill() } catch { /* ignore */ }
        }
        resolve(value)
      }

      try {
        child = fork(runner, [], {
          cwd: payload.moduleDir,
          env: nodeEnvironment(host, electron),
          execPath: process.execPath,
          execArgv,
          silent: true,
          windowsHide: true,
          serialization: 'advanced',
        })
      } catch (error: any) {
        fail(scriptError('node-unavailable', `could not start the Node runtime: ${error?.message ?? String(error)}`))
        return
      }

      child.on('error', (error: any) => {
        fail(scriptError('node-unavailable', `could not start the Node runtime: ${error?.message ?? String(error)}`))
      })
      child.on('exit', (code: number | null, signalName: NodeJS.Signals | null) => {
        if (finished) return
        const detail = signalName === null ? `exit code ${String(code)}` : `signal ${signalName}`
        const suffix = stderrTail.trim() === '' ? '' : `: ${stderrTail.trim()}`
        fail(scriptError('script-error', `the Node script process exited before returning a result (${detail})${suffix}`))
      })
      child.stdout?.on('data', () => { /* drain script stdout without retaining it */ })
      child.stderr?.on('data', (chunk: Buffer) => {
        stderrTail = (stderrTail + chunk.toString('utf8')).slice(-4096)
      })
      child.on('message', (message: any) => {
        if (finished || message === null || typeof message !== 'object') return
        if (message.type === 'call') {
          void Promise.resolve()
            .then(() => invokeHost(host, message.capability, message.args))
            .then(value => {
              if (!finished) child.send({ type: 'reply', id: message.id, ok: true, value })
            }, error => {
              if (!finished) child.send({ type: 'reply', id: message.id, ok: false, error: serializeError(error) })
            })
            .catch(() => { /* child disconnected during reply */ })
          return
        }
        if (message.type !== 'done') return
        if (message.ok === true) {
          if (resultSize(message.value) > SCRIPT_LIMITS.maxResultBytes) {
            fail(scriptError('script-result-too-large', 'the script result is too large'))
            return
          }
          succeed(message.value)
        } else {
          fail(restoreError(message.error))
        }
      })

      onAbort = () => fail(abortedError())
      if (signal !== undefined) {
        if (signal.aborted) {
          fail(abortedError())
          return
        }
        signal.addEventListener('abort', onAbort, { once: true })
      }
      timer = setTimeout(() => {
        fail(scriptError('script-timeout', 'the script exceeded its time limit'))
      }, limits.wallLimitMs)

      child.send({ type: 'run', payload }, (error: any) => {
        if (error) fail(scriptError('node-unavailable', `could not send a job to the Node runtime: ${error?.message ?? String(error)}`))
      })
    })
  } finally {
    if (timer !== undefined) clearTimeout(timer)
    if (onAbort !== undefined) signal?.removeEventListener('abort', onAbort)
  }
}

export async function runNodeScript(options: RunNodeScriptOptions) {
  const source = normalizeScriptSource(options.source)
  if (source === '') throw scriptError('invalid-script', 'a script is required')
  if (source.length > SCRIPT_LIMITS.maxSourceLength) {
    throw scriptError('script-too-long', `script exceeds ${SCRIPT_LIMITS.maxSourceLength} characters`)
  }
  const limits: NodeScriptLimits = { ...NODE_SCRIPT_LIMITS, ...(options.limits ?? {}) }
  const moduleDir = typeof options.host?.nodeModuleDir === 'string' && options.host.nodeModuleDir !== ''
    ? options.host.nodeModuleDir
    : process.cwd()
  if (options.signal?.aborted === true) throw abortedError()
  await acquireNodeSlot(options.signal)
  try {
    try {
      prepareNodeModuleDir(moduleDir)
    } catch (error: any) {
      throw scriptError('node-unavailable', `could not prepare the Node script directory: ${error?.message ?? String(error)}`)
    }
    const payload = {
      action: 'run',
      source,
      kind: options.kind,
      value: options.value,
      moduleDir,
      host: hostPayload(options.host),
      env: options.host?.getEnvSnapshot?.() ?? {},
    }
    return await runChild(payload, { host: options.host, signal: options.signal, limits })
  } finally {
    releaseNodeSlot()
  }
}

export async function validateNodeScriptSource(source: unknown, options: { signal?: AbortSignal, limits?: Partial<NodeScriptLimits> } = {}) {
  const text = normalizeScriptSource(source)
  if (text === '') throw scriptError('invalid-script', 'a script is required')
  if (text.length > SCRIPT_LIMITS.maxSourceLength) {
    throw scriptError('script-too-long', `script exceeds ${SCRIPT_LIMITS.maxSourceLength} characters`)
  }
  const limits: NodeScriptLimits = { ...NODE_SCRIPT_LIMITS, ...(options.limits ?? {}) }
  if (options.signal?.aborted === true) throw abortedError()
  await acquireNodeSlot(options.signal)
  try {
    try {
      await runChild({ action: 'validate', source: text }, { signal: options.signal, limits })
      return true
    } catch (error: any) {
      if (error?.code === 'script-timeout' || error?.code === 'aborted' || error?.code === 'node-unavailable') throw error
      throw scriptError('invalid-script', truncateMessage(error?.message ?? 'the script is not valid JavaScript'))
    }
  } finally {
    releaseNodeSlot()
  }
}
