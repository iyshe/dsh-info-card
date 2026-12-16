import test from 'node:test'
import assert from 'node:assert/strict'
import { runScript } from '../src/host/core/script-runtime.ts'
import { createScriptHost } from '../src/host/core/script-context.ts'
import { createParamResolver } from '../src/host/core/resolver.ts'

function fixture(options = {}) {
  const runtimes = new Map([
    ['demo', {
      id: 'demo', label: 'Demo', builtin: false,
      params: [
        { key: 'region', label: 'Region', type: 'text', value: 'cn' },
        { key: 'key', label: 'Key', type: 'secret', ref: 'IC_DEMO' },
        ...(options.params ?? []),
      ],
    }],
    ['other', {
      id: 'other', label: 'Other', builtin: false,
      params: [{ key: 'value', label: 'Value', type: 'text', value: 'X' }],
    }],
  ])
  const env = {
    processEnv: options.processEnv ?? {},
    resolveCredential: async ref => options.secrets?.[ref],
    fetchPolicy: { timeoutMs: 5000, maxResponseBytes: 65536, allowHttp: false },
    lookupImpl: async () => [{ address: '93.184.216.34' }],
    fetchImpl: options.fetchImpl,
    runtimesById: runtimes,
    paramCache: new Map(),
    fnCache: new Map(),
    requestCache: new Map(),
    systemUsage: options.systemUsage ?? {
      cpu: async () => 0.25,
      memory: () => 0.5,
    },
    dsh: { version: '1.2.3', ...(options.dsh ?? {}) },
  }
  const resolver = createParamResolver(runtimes, env)
  const host = createScriptHost({ env, platform: runtimes.get('demo'), resolver, owner: 'test' })
  return { env, runtimes, host }
}

test('ctx.params, ctx.platforms, env and system are lazy and awaitable', async () => {
  const { host } = fixture({
    processEnv: { SET: 'yes' },
    secrets: { IC_DEMO: 's3cret' },
  })
  const result = await runScript({
    source: `async function (ctx) {
      return [
        await ctx.params.region,
        await ctx.params.key,
        await ctx.platforms.other.params.value,
        ctx.platforms.nope === undefined,
        ctx.params.nope === undefined,
        ctx.env.SET,
        ctx.env.NOPE === undefined,
        await ctx.system.version,
        typeof await ctx.system.hostname,
        await ctx.system.cpuUsage,
        await ctx.system.memoryUsage,
      ]
    }`,
    kind: 'value',
    host,
  })
  assert.deepEqual(result, ['cn', 's3cret', 'X', true, true, 'yes', true, '1.2.3', 'string', 0.25, 0.5])
})

test('whole-machine usage stays distinct from the DSH process memory text', async () => {
  const { host } = fixture({ dsh: { memory: 5 * 1024 * 1024 } })
  const result = await runScript({
    source: `async function (ctx) {
      return [
        await ctx.system.memory,
        await ctx.system.memoryUsage,
        await ctx.system.cpuUsage,
      ]
    }`,
    kind: 'value',
    host,
  })
  assert.deepEqual(result, ['5 MB', 0.5, 0.25])
})

test('whole-machine usage failures keep their stable codes', async () => {
  const { host } = fixture({
    systemUsage: {
      cpu: async () => {
        const error = new Error('no CPU counters')
        error.code = 'cpu-unavailable'
        throw error
      },
      memory: () => {
        const error = new Error('no memory total')
        error.code = 'memory-unavailable'
        throw error
      },
    },
  })
  await assert.rejects(
    runScript({
      source: 'async function (ctx) { return await ctx.system.cpuUsage }',
      kind: 'value',
      host,
    }),
    error => error.code === 'cpu-unavailable',
  )
  await assert.rejects(
    runScript({
      source: 'async function (ctx) { return await ctx.system.memoryUsage }',
      kind: 'value',
      host,
    }),
    error => error.code === 'memory-unavailable',
  )
})

test('a missing secret rejects with the stable unconfigured host error', async () => {
  const { host } = fixture()
  await assert.rejects(
    runScript({
      source: 'async function (ctx) { return await ctx.params.key }',
      kind: 'value',
      host,
    }),
    error => error.code === 'missing-credential' && error.unconfigured === true,
  )
})

test('ctx.util.format helpers and synchronous env reads are available', async () => {
  const { host } = fixture({ processEnv: { SET: 'yes' } })
  const result = await runScript({
    source: `async function (ctx) {
      return [
        ctx.util.format.currency(12.5, "¥"),
        ctx.util.format.compact(12000),
        ctx.util.format.percent(0.5, 1),
        ctx.util.format.template("{value}°C", { value: "9" }),
        ctx.env.SET,
      ]
    }`,
    kind: 'value',
    host,
  })
  assert.deepEqual(result, ['¥12.50', '12K', '0.5%', '9°C', 'yes'])
})

test('unknown platforms and parameters return undefined', async () => {
  const { host } = fixture()
  const result = await runScript({
    source: 'async function (ctx) { return [ctx.platforms.missing === undefined, ctx.params.missing === undefined, ctx.platforms.other.params.missing === undefined] }',
    kind: 'value',
    host,
  })
  assert.deepEqual(result, [true, true, true])
})

test('ctx.util exposes the migration compatibility helpers', async () => {
  const { host } = fixture({ processEnv: { SET: 'yes' } })
  const result = await runScript({
    source: `async function (ctx) {
      const error = ctx.util.error("bad-value", "boom")
      return [
        error.name,
        error.code,
        ctx.util.maybeNumber("12"),
        ctx.util.number("12"),
        ctx.util.boolean("yes"),
        ctx.util.extract({ a: [{ b: 1 }] }, ["a", 0, "b"], "$.a[0].b"),
        await ctx.util.requireParam("region"),
        ctx.util.requireEnv("SET"),
      ]
    }`,
    kind: 'value',
    host,
  })
  assert.deepEqual(result, ['bad-value', 'bad-value', 12, 12, true, 1, 'cn', 'yes'])
})

test('tools live under ctx.util and integration helpers under ctx.integration', async () => {
  const { host } = fixture()
  const result = await runScript({
    source: 'async function (ctx) { return [await ctx.util.md5("a"), ctx.util.number("2"), ctx.util.boolean("yes"), ctx.legacy === undefined, ctx.md5 === undefined, typeof ctx.integration.dsh.usage] }',
    kind: 'value',
    host,
  })
  assert.deepEqual(result, ['0cc175b9c0f1b6a831c399e269772661', 2, true, true, true, 'function'])
})

test('ctx.util.regex is available inside scripts', async () => {
  const { host } = fixture()
  const result = await runScript({
    source: `async function (ctx) {
      return {
        ok: ctx.util.regex.test("Hello 42", "^hello", "i"),
        first: ctx.util.regex.match("order 12.5 USD", "[0-9]+(?:[.][0-9]+)?"),
        all: ctx.util.regex.matchAll("a1b22", "[0-9]+"),
        groups: ctx.util.regex.groups("id=42", "(?<key>[a-z]+)=(?<value>[0-9]+)"),
        numbers: ctx.util.regex.numbers("tax 1,234.50 and -0.5"),
        replaced: ctx.util.regex.replace("a-b", "-", "+"),
        parts: ctx.util.regex.split("a1b2", "[0-9]"),
        escaped: ctx.util.regex.escape("a.b"),
      }
    }`,
    kind: 'value',
    host,
  })
  assert.deepEqual(result, {
    ok: true,
    first: '12.5',
    all: ['1', '22'],
    groups: { key: 'id', value: '42' },
    numbers: [1234.5, -0.5],
    replaced: 'a+b',
    parts: ['a', 'b', ''],
    escaped: 'a\\.b',
  })
})

test('ctx.util.regex reports invalid patterns as script errors', async () => {
  const { host } = fixture()
  await assert.rejects(
    runScript({
      source: 'async function (ctx) { return ctx.util.regex.test("x", "(") }',
      kind: 'value',
      host,
    }),
    error => error.code === 'invalid-regex',
  )
})
