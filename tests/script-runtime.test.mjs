import test from 'node:test'
import assert from 'node:assert/strict'
import { runScript, validateScriptSource } from '../src/host/core/script-runtime.ts'

function baseHost(overrides = {}) {
  return {
    platformId: 'demo',
    platformIds: ['demo', 'other'],
    getParam: () => undefined,
    getEnv: () => undefined,
    getSystem: () => undefined,
    request: () => undefined,
    callFunction: () => undefined,
    format: () => undefined,
    functionPaths: {},
    ...overrides,
  }
}

test('loads QuickJS WASM and evaluates a script function', async () => {
  const result = await runScript({
    source: 'async function (ctx) { return 1 + 1 }',
    kind: 'value',
    host: baseHost(),
  })
  assert.equal(result, 2)
})

test('supports async/await, Promise and local helpers', async () => {
  const result = await runScript({
    source: 'async function (ctx) { const format = (v) => String(v); return format(await Promise.resolve(42)) }',
    kind: 'value',
    host: baseHost(),
  })
  assert.equal(result, '42')
})

test('awaits host functions through the sandbox bridge', async () => {
  const host = baseHost({
    functionPaths: { hello: 'util.hello' },
    callFunction: async (name, args) => {
      assert.equal(name, 'hello')
      assert.deepEqual(args, ['world'])
      await new Promise(resolve => setTimeout(resolve, 5))
      return { text: `hello ${args[0]}` }
    },
  })
  const result = await runScript({
    source: 'async function (ctx) { return (await ctx.util.hello("world")).text }',
    kind: 'value',
    host,
  })
  assert.equal(result, 'hello world')
})

test('awaits several host calls in one script and keeps the module reusable', async () => {
  const host = baseHost({
    functionPaths: { first: 'util.first', second: 'util.second', third: 'util.third' },
    callFunction: async name => name,
  })
  const source = `async function (ctx) {
    const first = await ctx.util.first()
    const second = await ctx.util.second()
    return [first, second, await ctx.util.third()]
  }`
  for (let index = 0; index < 2; index += 1) {
    const result = await runScript({ source, kind: 'value', host })
    assert.deepEqual(result, ['first', 'second', 'third'])
  }
})

test('exposes no Node or browser host globals', async () => {
  const result = await runScript({
    source: 'async function (ctx) { return [typeof process, typeof window, typeof require, typeof fetch] }',
    kind: 'value',
    host: baseHost(),
  })
  assert.deepEqual(result, ['undefined', 'undefined', 'undefined', 'undefined'])
})

test('nested script evaluations do not deadlock the module pool', async () => {
  const innerHost = baseHost({
    functionPaths: { inner: 'util.inner' },
    callFunction: async (name) => {
      if (name !== 'inner') throw new Error('unexpected function')
      await new Promise(resolve => setTimeout(resolve, 5))
      return 21
    },
  })
  const host = baseHost({
    functionPaths: { outer: 'util.outer' },
    callFunction: async (name) => {
      if (name !== 'outer') throw new Error('unexpected function')
      const value = await runScript({
        source: 'async function (ctx) { return await ctx.util.inner() * 2 }',
        kind: 'value',
        host: innerHost,
      })
      return value
    },
  })
  const result = await runScript({
    source: 'async function (ctx) { return await ctx.util.outer() }',
    kind: 'value',
    host,
  })
  assert.equal(result, 42)
})

test('bounded concurrency still settles queued evaluations', async () => {
  let active = 0
  let peak = 0
  const host = baseHost({
    functionPaths: { wait: 'util.wait' },
    callFunction: async () => {
      active++
      peak = Math.max(peak, active)
      await new Promise(resolve => setTimeout(resolve, 10))
      active--
      return 'done'
    },
  })
  const results = await Promise.all(Array.from({ length: 8 }, () => runScript({
    source: 'async function (ctx) { return await ctx.util.wait() }',
    kind: 'value',
    host,
  })))
  assert.deepEqual(results, Array(8).fill('done'))
  assert.ok(peak >= 1 && peak <= 4, `peak concurrency ${peak} should stay within bounds`)
})

test('interrupts an infinite loop with a script timeout', async () => {
  await assert.rejects(
    runScript({
      source: 'async function (ctx) { while (true) {} }',
      kind: 'value',
      host: baseHost(),
      limits: { cpuLimitMs: 50, wallLimitMs: 2000 },
    }),
    (error) => error.code === 'script-timeout',
  )
})

test('enforces the sandbox memory limit', async () => {
  await assert.rejects(
    runScript({
      source: 'async function (ctx) { const a = []; while (true) a.push("x".repeat(1024 * 1024)) }',
      kind: 'value',
      host: baseHost(),
      limits: { memoryLimitBytes: 2 * 1024 * 1024, cpuLimitMs: 1000, wallLimitMs: 5000 },
    }),
    (error) => error.code === 'script-memory',
  )
})

test('classifies syntax errors and non-function sources', async () => {
  await assert.rejects(validateScriptSource('async function (ctx) {'), (error) => error.code === 'invalid-script')
  await assert.rejects(validateScriptSource('1 + 1'), (error) => error.code === 'invalid-script')
  await assert.rejects(validateScriptSource('x'.repeat(20 * 1024)), (error) => error.code === 'script-too-long')
  assert.equal(await validateScriptSource('async function (ctx) { return 1 }'), true)
})

test('dynamic import cannot load host modules', async () => {
  await assert.rejects(
    runScript({
      source: 'async function (ctx) { return await import("node:fs") }',
      kind: 'value',
      host: baseHost(),
    }),
    (error) => typeof error.code === 'string' && error.code !== '',
  )
})

test('propagates host error codes and the unconfigured flag', async () => {
  const host = baseHost({
    functionPaths: { missing: 'util.missing' },
    callFunction: async () => {
      const error = new Error('the key is missing')
      error.code = 'missing-credential'
      error.unconfigured = true
      throw error
    },
  })
  await assert.rejects(
    runScript({
      source: 'async function (ctx) { return await ctx.util.missing() }',
      kind: 'value',
      host,
    }),
    (error) => error.code === 'missing-credential' && error.unconfigured === true && /key is missing/.test(error.message),
  )
})

test('classifies user-thrown errors as script errors', async () => {
  await assert.rejects(
    runScript({
      source: 'async function (ctx) { throw new Error("boom") }',
      kind: 'value',
      host: baseHost(),
    }),
    (error) => error.code === 'script-error' && /boom/.test(error.message),
  )
})

test('supports color-script argument order', async () => {
  const result = await runScript({
    source: 'async function (value, ctx) { return typeof value === "string" && value === "hot" ? "danger" : "default" }',
    kind: 'color',
    value: 'hot',
    host: baseHost(),
  })
  assert.equal(result, 'danger')
})
