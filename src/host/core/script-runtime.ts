/**
 * Host-only QuickJS sandbox used for user scripts.
 *
 * Host functions are bridged through real QuickJS promises so guest scripts
 * can await them with ordinary async/await. The promise pump drains guest jobs
 * while host promises settle; the engine is the plain single-file build.
 */
import { AsyncLocalStorage } from 'node:async_hooks'
import { newQuickJSWASMModuleFromVariant } from 'quickjs-emscripten-core'
import variant from '@jitl/quickjs-singlefile-mjs-release-sync'
import { SCRIPT_LIMITS } from './script-limits.ts'

export { SCRIPT_LIMITS }

const REGEX_NUMBER_SOURCE = '(?<![A-Za-z0-9_.])[+-]?(?:(?:\\d{1,3}(?:,\\d{3})+|\\d+)(?:\\.\\d+)?|\\.\\d+)(?:[eE][+-]?\\d+)?|(?:\\d{1,3}(?:,\\d{3})+|\\d+)(?:\\.\\d+)?(?:[eE][+-]?\\d+)?'
const REGEX_ESCAPE_SOURCE = '[.*+?^${}()|[\\]\\\\]'
const REGEX_ESCAPE_REPLACEMENT = '\\$&'

const scriptScope = new AsyncLocalStorage<boolean>()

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

/** Remove outer whitespace and trailing semicolons; scripts are function expressions. */
export function normalizeScriptSource(source: unknown) {
  return typeof source === 'string' ? source.trim().replace(/;+\s*$/, '') : ''
}

export interface ScriptHost {
  platformId: string
  platformIds?: string[]
  paramKeys?: Record<string, string[]>
  systemFields?: string[]
  functionPaths?: Record<string, string>
  getParam(platformId: string, key: string): unknown
  getEnv(name: string): unknown
  getSystem(name: string): unknown
  request(options: unknown): unknown
  callFunction(name: string, args: unknown[]): unknown
  format(kind: string, args: unknown[]): unknown
}

export interface RunScriptOptions {
  source: unknown
  kind: 'value' | 'param' | 'color'
  value?: unknown
  host: ScriptHost
  signal?: AbortSignal
  limits?: Partial<typeof SCRIPT_LIMITS>
}

/** Idle modules are reused; QuickJS WASM modules cannot be disposed. */
const idleModules: any[] = []
let topLevelActive = 0
const topLevelWaiters: Array<() => void> = []

async function createModule() {
  return newQuickJSWASMModuleFromVariant(variant as any)
}

async function acquireModule(nested: boolean) {
  if (nested) {
    return idleModules.length > 0 ? idleModules.pop() : createModule()
  }
  if (topLevelActive >= SCRIPT_LIMITS.maxConcurrent) {
    await new Promise<void>(resolve => topLevelWaiters.push(resolve))
  }
  topLevelActive += 1
  try {
    return idleModules.length > 0 ? idleModules.pop() : await createModule()
  } catch (error) {
    releaseTopLevelSlot()
    throw error
  }
}

function releaseModule(module: any) {
  if (module !== undefined) idleModules.push(module)
}

function releaseTopLevelSlot() {
  topLevelActive = Math.max(0, topLevelActive - 1)
  const next = topLevelWaiters.shift()
  if (next !== undefined) next()
}

function toHandle(context: any, value: any): any {
  if (value === undefined) return context.undefined
  if (value === null) return context.null
  if (typeof value === 'boolean') return value ? context.true : context.false
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw scriptError('invalid-result', 'a script returned a non-finite number')
    return context.newNumber(value)
  }
  if (typeof value === 'string') return context.newString(value)
  if (Array.isArray(value)) {
    const handle = context.newArray()
    for (let index = 0; index < value.length; index++) {
      const child = toHandle(context, value[index])
      context.setProp(handle, index, child)
      if (child !== context.undefined && child !== context.null && child !== context.true && child !== context.false) child.dispose?.()
    }
    return handle
  }
  if (typeof value === 'object') {
    const handle = context.newObject()
    for (const [key, entry] of Object.entries(value)) {
      const child = toHandle(context, entry)
      context.setProp(handle, key, child)
      if (child !== context.undefined && child !== context.null && child !== context.true && child !== context.false) child.dispose?.()
    }
    return handle
  }
  throw scriptError('invalid-result', `cannot pass a ${typeof value} value into the script sandbox`)
}

function errorHandle(context: any, error: any) {
  const name = typeof error?.code === 'string' && error.code !== ''
    ? error.code
    : typeof error?.name === 'string' && error.name !== ''
      ? error.name
      : 'Error'
  const handle = context.newError({ name, message: truncateMessage(error?.message ?? error) })
  if (typeof error?.code === 'string' && error.code !== '') {
    const codeHandle = context.newString(error.code)
    context.setProp(handle, 'code', codeHandle)
    codeHandle.dispose()
  }
  if (error?.unconfigured === true) {
    context.setProp(handle, 'unconfigured', context.true)
  }
  return handle
}

function makeSandbox(module: any, limits: typeof SCRIPT_LIMITS, signal?: AbortSignal) {
  let timedOut = false
  let aborted = false
  let disposed = false
  let hostActive = 0
  let hostWaitStarted = 0
  let pausedTotal = 0
  const startedAt = Date.now()
  const wallDeadline = startedAt + limits.wallLimitMs
  const interruptHandler = () => {
    const now = Date.now()
    if (signal?.aborted === true) {
      aborted = true
      return true
    }
    const pausedNow = hostActive > 0 ? now - hostWaitStarted : 0
    const elapsed = now - startedAt - pausedTotal - pausedNow
    if (elapsed > limits.cpuLimitMs || now > wallDeadline) {
      timedOut = true
      return true
    }
    return false
  }
  const runtime = module.newRuntime({
    memoryLimitBytes: limits.memoryLimitBytes,
    interruptHandler,
  })
  const context = runtime.newContext()
  const beginHost = () => {
    if (hostActive === 0) hostWaitStarted = Date.now()
    hostActive += 1
  }
  const endHost = () => {
    if (hostActive <= 0) return
    hostActive -= 1
    if (hostActive === 0) pausedTotal += Date.now() - hostWaitStarted
  }
  const remaining = () => wallDeadline - Date.now()
  const dispose = () => {
    disposed = true
    try { context.dispose() } finally {
      try { runtime.dispose() } catch { /* ignore disposal errors */ }
    }
  }
  return {
    context,
    runtime,
    beginHost,
    endHost,
    dispose,
    remaining,
    isDisposed: () => disposed,
    markTimedOut: () => { timedOut = true },
    flags: { get timedOut() { return timedOut }, get aborted() { return aborted } },
  }
}

function registerBridge(context: any, sandbox: any, name: string, fn: (...args: any[]) => unknown) {
  const handle = context.newFunction(name, (...args: any[]) => {
    if (sandbox.isDisposed()) {
      return { error: errorHandle(context, scriptError('aborted', 'the script is no longer running')) }
    }
    let result
    try {
      result = fn(...args)
    } catch (error) {
      return { error: errorHandle(context, error) }
    }
    if (result !== null && typeof result === 'object' && typeof result.then === 'function') {
      sandbox.beginHost()
      const deferred = context.newPromise()
      Promise.resolve(result).then(value => {
        if (sandbox.isDisposed()) return
        let resolvedHandle: any
        try {
          resolvedHandle = toHandle(context, value)
          deferred.resolve(resolvedHandle)
        } catch (error) {
          try { deferred.reject(errorHandle(context, error)) } catch { /* context is gone */ }
        } finally {
          if (resolvedHandle !== undefined && resolvedHandle !== context.undefined && resolvedHandle !== context.null && resolvedHandle !== context.true && resolvedHandle !== context.false) {
            resolvedHandle.dispose?.()
          }
        }
      }, error => {
        if (sandbox.isDisposed()) return
        let rejectedHandle: any
        try {
          rejectedHandle = errorHandle(context, error)
          deferred.reject(rejectedHandle)
        } catch { /* context is gone */ } finally {
          if (rejectedHandle !== undefined && rejectedHandle !== context.undefined && rejectedHandle !== context.null && rejectedHandle !== context.true && rejectedHandle !== context.false) {
            rejectedHandle.dispose?.()
          }
        }
      }).finally(() => {
        sandbox.endHost()
      })
      return deferred.handle
    }
    try {
      return toHandle(context, result)
    } catch (error) {
      return { error: errorHandle(context, error) }
    }
  })
  context.setProp(context.global, name, handle)
  handle.dispose()
}

function bootstrapCode(host: ScriptHost) {
  const platformIds = Array.isArray(host.platformIds) ? host.platformIds : [host.platformId]
  return `(function () {
    const __platforms = new Set(${JSON.stringify(platformIds)});
    const __paramKeys = new Map(Object.entries(${JSON.stringify(host.paramKeys ?? {})}).map(([id, keys]) => [id, new Set(keys)]));
    const __systemFields = new Set(${JSON.stringify(host.systemFields ?? [])});
    const __current = ${JSON.stringify(String(host.platformId ?? ''))};
    const __functionPaths = ${JSON.stringify(host.functionPaths ?? {})};
    const __unwrap = (value) => value;
    const __param = (platformId, key) => {
      if (typeof platformId !== "string" || typeof key !== "string") return undefined;
      const keys = __paramKeys.get(platformId);
      if (keys === undefined || !keys.has(key)) return undefined;
      return __dshParam(platformId, key);
    };
    const __paramsOf = (platformId) => new Proxy(Object.create(null), {
      get(_, key) { return __param(platformId, key); }
    });
    const __format = {
      currency: (value, symbol) => __unwrap(__dshFormat("currency", [value, symbol])),
      compact: (value) => __unwrap(__dshFormat("compact", [value])),
      percent: (value, decimals) => __unwrap(__dshFormat("percent", [value, decimals])),
      template: (template, fields) => __unwrap(__dshFormat("template", [template, fields])),
    };
    const __makeError = (name, message) => {
      const error = new Error(message);
      error.name = name;
      error.code = name;
      return error;
    };
    const __namespaces = {};
    const __putFunction = (path, wrapper) => {
      const segments = String(path).split(".");
      let current = __namespaces;
      for (let index = 0; index < segments.length - 1; index += 1) {
        const key = segments[index];
        if (current[key] === null || typeof current[key] !== "object") current[key] = {};
        current = current[key];
      }
      current[segments[segments.length - 1]] = wrapper;
    };
    for (const [id, path] of Object.entries(__functionPaths)) {
      if (typeof path !== "string" || path === "") continue;
      __putFunction(path, (...args) => __unwrap(__dshCall(id, args)));
    }
    const __util = __namespaces.util = __namespaces.util || {};
    const __integration = __namespaces.integration = __namespaces.integration || {};
    __util.format = __format;
    __util.error = (name, message) => __makeError(name, message);
    __util.maybeNumber = (value) => {
      if (typeof value === "number" && Number.isFinite(value)) return value;
      if (typeof value === "string" && value.trim() !== "") {
        const number = Number(value);
        if (Number.isFinite(number)) return number;
      }
      return undefined;
    };
    __util.number = (value) => {
      if (typeof value === "number" && Number.isFinite(value)) return value;
      if (typeof value === "string" && value.trim() !== "") {
        const number = Number(value.trim());
        if (Number.isFinite(number)) return number;
      }
      if (typeof value === "boolean") return value ? 1 : 0;
      throw __makeError("invalid-value", "the value is not a number");
    };
    __util.text = (value) => {
      if (value === undefined || value === null) return "";
      if (typeof value === "string") return value;
      if (typeof value === "object") {
        try { return JSON.stringify(value); } catch { return String(value); }
      }
      return String(value);
    };
    __util.boolean = (value) => {
      if (typeof value === "boolean") return value;
      if (typeof value === "number") return value !== 0;
      if (typeof value === "string") {
        const text = value.trim().toLowerCase();
        if (["true", "1", "on", "yes"].includes(text)) return true;
        if (["false", "0", "off", "no", ""].includes(text)) return false;
      }
      throw __makeError("invalid-value", "the value is not a boolean");
    };
    __util.extract = (root, segments, path) => {
      let current = root;
      for (const segment of segments) {
        if (typeof segment === "number") {
          if (!Array.isArray(current) || segment >= current.length) throw __makeError("invalid-path", "path not found: " + path);
          current = current[segment];
        } else if (segment !== null && typeof segment === "object") {
          if (!Array.isArray(current)) throw __makeError("invalid-path", "path not found: " + path);
          const selector = segment.select;
          let match;
          for (const entry of current) {
            if (entry === null || typeof entry !== "object") continue;
            if (String(entry[selector.field]) === selector.value) {
              match = entry;
              break;
            }
          }
          if (match === undefined) throw __makeError("invalid-path", "path not found: " + path);
          current = match;
        } else {
          if (current === null || typeof current !== "object" || !Object.prototype.hasOwnProperty.call(current, segment)) {
            throw __makeError("invalid-path", "path not found: " + path);
          }
          current = current[segment];
        }
      }
      return current;
    };
    const __numberSource = ${JSON.stringify(REGEX_NUMBER_SOURCE)};
    const __escapeSource = ${JSON.stringify(REGEX_ESCAPE_SOURCE)};
    const __escapeReplacement = ${JSON.stringify(REGEX_ESCAPE_REPLACEMENT)};
    const __regexCompile = (pattern, flags) => {
      try {
        return new RegExp(__util.text(pattern), __util.text(flags));
      } catch (error) {
        throw __makeError("invalid-regex", "invalid regular expression: " + (error && error.message ? error.message : String(error)));
      }
    };
    const __regexAll = (text, regex) => {
      const matches = [];
      let match;
      while ((match = regex.exec(text)) !== null) {
        matches.push(match[0]);
        if (match[0] === "") regex.lastIndex += 1;
      }
      return matches;
    };
    __util.regex = {
      test: (value, pattern, flags) => __regexCompile(pattern, flags).test(__util.text(value)),
      match: (value, pattern, flags) => {
        const match = __regexCompile(pattern, flags).exec(__util.text(value));
        return match === null ? "" : match[0];
      },
      matchAll: (value, pattern, flags) => {
        const rawFlags = __util.text(flags);
        const globalFlags = rawFlags.indexOf("g") === -1 ? rawFlags + "g" : rawFlags;
        return __regexAll(__util.text(value), __regexCompile(pattern, globalFlags));
      },
      groups: (value, pattern, flags) => {
        const match = __regexCompile(pattern, flags).exec(__util.text(value));
        if (match === null || match.groups === undefined) return undefined;
        return Object.assign({}, match.groups);
      },
      replace: (value, pattern, replacement, flags) => __util.text(value).replace(__regexCompile(pattern, flags), __util.text(replacement)),
      split: (value, pattern, flags) => __util.text(value).split(__regexCompile(pattern, flags)),
      numbers: (value) => {
        const numbers = [];
        for (const token of __regexAll(__util.text(value), new RegExp(__numberSource, "g"))) {
          const number = Number(token.replace(/,/g, ""));
          if (Number.isFinite(number)) numbers.push(number);
        }
        return numbers;
      },
      escape: (value) => __util.text(value).replace(new RegExp(__escapeSource, "g"), __escapeReplacement),
    };
    __util.requireParam = async (name) => {
      const value = await __ctx["params"][name];
      if (value === undefined) throw __makeError("missing-param", "parameter is not configured: " + name);
      return value;
    };
    __util.requireEnv = (name) => {
      const value = __ctx["env"][name];
      if (value === undefined) throw __makeError("missing-env", "environment variable is not set: " + name);
      return value;
    };
    const __ctx = new Proxy(Object.create(null), {
      get(_, prop) {
        if (prop === "params") return __paramsOf(__current);
        if (prop === "platforms") return new Proxy(Object.create(null), {
          get(_, id) {
            if (typeof id !== "string" || !__platforms.has(id)) return undefined;
            return { params: __paramsOf(id) };
          }
        });
        if (prop === "env") return new Proxy(Object.create(null), {
          get(_, name) { return typeof name === "string" ? __unwrap(__dshEnv(name)) : undefined; }
        });
        if (prop === "system") return new Proxy(Object.create(null), {
          get(_, name) {
            if (typeof name !== "string" || !__systemFields.has(name)) return undefined;
            return __dshSystem(name);
          }
        });
        if (prop === "request") return (options) => __unwrap(__dshRequest(options == null ? {} : options));
        if (prop === "util") return __util;
        if (prop === "integration") return __integration;
        return undefined;
      }
    });
    return __ctx;
  })()`
}

function literal(value: unknown) {
  if (value === undefined) return 'undefined'
  return JSON.stringify(value)
}

function installBridges(context: any, sandbox: any, host: ScriptHost) {
  const readString = (handle: any) => context.getString(handle)
  const readValue = (handle: any) => context.dump(handle)

  registerBridge(context, sandbox, '__dshParam', async (platformIdHandle: any, keyHandle: any) => {
    const platformId = readString(platformIdHandle)
    const key = readString(keyHandle)
    return host.getParam(platformId, key)
  })
  registerBridge(context, sandbox, '__dshEnv', (nameHandle: any) => host.getEnv(readString(nameHandle)))
  registerBridge(context, sandbox, '__dshSystem', async (nameHandle: any) => host.getSystem(readString(nameHandle)))
  registerBridge(context, sandbox, '__dshRequest', async (optionsHandle: any) => host.request(readValue(optionsHandle)))
  registerBridge(context, sandbox, '__dshCall', async (nameHandle: any, argsHandle: any) => {
    const args = readValue(argsHandle)
    return host.callFunction(readString(nameHandle), Array.isArray(args) ? args : [])
  })
  registerBridge(context, sandbox, '__dshFormat', (kindHandle: any, argsHandle: any) => {
    const args = readValue(argsHandle)
    return host.format(readString(kindHandle), Array.isArray(args) ? args : [])
  })
}

function dumpError(context: any, handle: any) {
  try {
    return context.dump(handle)
  } catch {
    return { name: 'Error', message: 'script failed' }
  }
}

function classifyError(dump: any, flags: any, signal?: AbortSignal) {
  if (flags.aborted || signal?.aborted === true) return scriptError('aborted', 'the script was cancelled')
  if (flags.timedOut) return scriptError('script-timeout', 'the script exceeded its time limit')
  const message = truncateMessage(dump?.message ?? dump?.stack ?? 'script failed')
  if (/out of memory/i.test(message)) return scriptError('script-memory', 'the script exceeded its memory limit')
  const code = typeof dump?.code === 'string' && dump.code !== ''
    ? dump.code
    : typeof dump?.name === 'string' && dump.name !== '' && dump.name !== 'Error'
      ? dump.name
      : 'script-error'
  const error = scriptError(code, message)
  if (dump?.unconfigured === true) error.unconfigured = true
  return error
}

function drainJobs(context: any) {
  const runtime = context.runtime
  let guard = 0
  while (typeof runtime.hasPendingJob === 'function' && runtime.hasPendingJob() && guard < 10000) {
    const result = runtime.executePendingJobs()
    if (result.error) {
      const error = result.error
      throw scriptError('script-error', truncateMessage(dumpError(context, error)?.message ?? 'script job failed'))
    }
    guard += 1
  }
}

async function settle(context: any, handle: any, sandbox: any, signal?: AbortSignal) {
  let handleDisposed = false
  const disposeHandle = () => {
    if (handleDisposed) return
    handleDisposed = true
    handle.dispose()
  }
  const state = context.getPromiseState(handle)
  if (state.type === 'fulfilled') {
    if (state.notAPromise) {
      try {
        return { ok: true, value: context.dump(handle) }
      } finally {
        disposeHandle()
      }
    }
    try {
      return { ok: true, value: context.dump(state.value) }
    } finally {
      state.value.dispose()
      disposeHandle()
    }
  }
  if (state.type === 'rejected') {
    try {
      const dump = dumpError(context, state.error)
      return { ok: false, error: classifyError(dump, sandbox.flags, signal) }
    } finally {
      state.error.dispose()
      disposeHandle()
    }
  }
  const timer = setTimeout(() => sandbox.markTimedOut(), Math.max(0, sandbox.remaining()))
  try {
    for (;;) {
      if (signal?.aborted === true || sandbox.flags.aborted) {
        throw scriptError('aborted', 'the script was cancelled')
      }
      if (sandbox.flags.timedOut) {
        throw scriptError('script-timeout', 'the script did not settle')
      }
      const current = context.getPromiseState(handle)
      if (current.type === 'fulfilled') {
        try {
          return { ok: true, value: context.dump(current.notAPromise ? handle : current.value) }
        } finally {
          if (!current.notAPromise) current.value.dispose()
          disposeHandle()
        }
      }
      if (current.type === 'rejected') {
        try {
          const dump = dumpError(context, current.error)
          return { ok: false, error: classifyError(dump, sandbox.flags, signal) }
        } finally {
          current.error.dispose()
          disposeHandle()
        }
      }
      try {
        drainJobs(context)
      } catch (error) {
        if ((signal as any)?.aborted === true) throw scriptError('aborted', 'the script was cancelled')
        if (sandbox.flags.timedOut) throw scriptError('script-timeout', 'the script did not settle')
        throw error
      }
      // Let host promises that resolve without suspending wasm run their
      // microtasks before the next promise-job drain.
      await new Promise<void>(resolve => setImmediate(resolve))
    }
  } finally {
    clearTimeout(timer)
    disposeHandle()
  }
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

export async function runScript(options: RunScriptOptions) {
  const limits = { ...SCRIPT_LIMITS, ...(options.limits ?? {}) }
  const source = normalizeScriptSource(options.source)
  if (source === '') throw scriptError('invalid-script', 'a script is required')
  if (source.length > limits.maxSourceLength) {
    throw scriptError('script-too-long', `script exceeds ${limits.maxSourceLength} characters`)
  }
  const nested = scriptScope.getStore() === true
  const module = await acquireModule(nested)
  let topSlotHeld = !nested
  let sandbox: any
  try {
    const result = await scriptScope.run(true, async () => {
      sandbox = makeSandbox(module, limits, options.signal)
      const context = sandbox.context
      installBridges(context, sandbox, options.host)
      const ctxExpr = bootstrapCode(options.host)
      const call = options.kind === 'color'
        ? `__fn(${literal(options.value)}, __ctx)`
        : '__fn(__ctx)'
      const code = `(function () {\n  const __ctx = ${ctxExpr};\n  const __fn = (\n${source}\n);\n  return ${call};\n})()`
      const evaluated = context.evalCode(code)
      if (evaluated.error) {
        const dump = dumpError(context, evaluated.error)
        evaluated.error.dispose()
        throw classifyError(dump, sandbox.flags, options.signal)
      }
      const settled = await settle(context, evaluated.value, sandbox, options.signal)
      if (!settled.ok) {
        throw settled.error
      }
      if (resultSize(settled.value) > limits.maxResultBytes) throw scriptError('script-result-too-large', 'the script result is too large')
      return settled.value
    })
    return result
  } catch (error) {
    if (error?.code && typeof error.code === 'string') throw error
    throw classifyError({ name: error?.name, message: error?.message }, sandbox?.flags ?? {}, options.signal)
  } finally {
    if (sandbox !== undefined) sandbox.dispose()
    releaseModule(module)
    if (topSlotHeld) {
      topSlotHeld = false
      releaseTopLevelSlot()
    }
  }
}

/** Compile one function-expression source without running its body. */
export async function validateScriptSource(source: unknown, options: { signal?: AbortSignal, limits?: Partial<typeof SCRIPT_LIMITS> } = {}) {
  const limits = { ...SCRIPT_LIMITS, ...(options.limits ?? {}) }
  const text = normalizeScriptSource(source)
  if (text === '') throw scriptError('invalid-script', 'a script is required')
  if (text.length > limits.maxSourceLength) throw scriptError('script-too-long', `script exceeds ${limits.maxSourceLength} characters`)
  const nested = scriptScope.getStore() === true
  const module = await acquireModule(nested)
  let sandbox: any
  try {
    return await scriptScope.run(true, async () => {
      sandbox = makeSandbox(module, limits, options.signal)
      const context = sandbox.context
      const evaluated = context.evalCode(`(\n${text}\n)`)
      if (evaluated.error) {
        const dump = dumpError(context, evaluated.error)
        evaluated.error.dispose()
        const error = classifyError(dump, sandbox.flags, options.signal)
        throw scriptError('invalid-script', error.message)
      }
      try {
        if (context.typeof(evaluated.value) !== 'function') {
          throw scriptError('invalid-script', 'the script must be a JavaScript function expression')
        }
        return true
      } finally {
        evaluated.value.dispose()
      }
    })
  } catch (error) {
    if (error?.code === 'invalid-script') throw error
    throw scriptError('invalid-script', truncateMessage(error?.message ?? 'the script is not valid JavaScript'))
  } finally {
    if (sandbox !== undefined) sandbox.dispose()
    releaseModule(module)
    if (!nested) releaseTopLevelSlot()
  }
}
