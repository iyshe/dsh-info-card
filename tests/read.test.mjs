import test from 'node:test'
import assert from 'node:assert/strict'
import { createPlatformRuntime } from '../src/host/presets/runtime.ts'

function jsonResponse(body) {
  return {
    ok: true,
    status: 200,
    headers: { get: name => (String(name).toLowerCase() === 'content-type' ? 'application/json' : null) },
    text: async () => JSON.stringify(body),
    body: null,
  }
}

function envOf({ fetchImpl, processEnv = {}, secrets = {} } = {}) {
  return {
    processEnv,
    resolveCredential: async ref => secrets[ref],
    fetchPolicy: { timeoutMs: 5000, maxResponseBytes: 65536, allowHttp: false },
    fetchImpl,
    lookupImpl: async () => [{ address: '93.184.216.34' }],
    paramCache: new Map(),
    fnCache: new Map(),
    requestCache: new Map(),
  }
}

const platform = {
  id: 'demo',
  label: 'Demo',
  builtin: false,
  params: [
    { key: 'region', label: 'Region', type: 'text', value: 'cn' },
    { key: 'token', label: 'Token', type: 'secret', ref: 'IC_DEMO' },
    { key: 'derived', label: 'Derived', type: 'script', script: 'async function (ctx) { return await ctx.util.md5("abc") }' },
  ],
}
const demo = createPlatformRuntime(platform)
const system = createPlatformRuntime({
  id: 'system',
  label: 'System',
  builtin: true,
  params: [{ key: 'hostname', label: 'Hostname', type: 'script', script: 'async function (ctx) { return await ctx.util.hostInfo("hostname") }' }],
})

function envWith(options = {}) {
  const env = envOf(options)
  env.runtimesById = new Map([[demo.id, demo], [system.id, system]])
  return env
}

const REQUEST_SCRIPT = `async function (ctx) {
  const region = await ctx.params.region
  const data = await ctx.request({ method: "GET", url: "https://api.test/v1/items?region=" + region })
  const item = data.items.find((entry) => String(entry.Level) === "session")
  return String(item.Percent)
}`

function requestDef(id, extra = {}) {
  return {
    id,
    label: id,
    platform: 'demo',
    script: REQUEST_SCRIPT,
    display: { type: 'text' },
    ...extra,
  }
}

function scriptDef(id, script, extra = {}) {
  return {
    id,
    label: id,
    platform: 'demo',
    script,
    display: { type: 'text' },
    ...extra,
  }
}

test('two items with the same script request share one fetch', async () => {
  let calls = 0
  const env = envWith({ fetchImpl: async () => { calls += 1; return jsonResponse({ items: [{ Level: 'session', Percent: 42 }] }) } })
  const metrics = await demo.read([requestDef('a'), requestDef('b')], env)
  assert.equal(calls, 1)
  assert.equal(metrics.get('a').status, 'ok')
  assert.equal(metrics.get('a').value, '42')
  assert.equal(metrics.get('b').value, '42')
})

test('a request script resolves platform parameters and reads a selector', async () => {
  let seen
  const env = envWith({
    fetchImpl: async url => {
      seen = url
      return jsonResponse({ items: [{ Level: 'weekly', Percent: 7 }, { Level: 'session', Percent: 42 }] })
    },
  })
  const metrics = await demo.read([requestDef('a')], env)
  assert.match(seen, /region=cn/)
  assert.equal(metrics.get('a').value, '42')
})

test('a request script can reference a computed parameter', async () => {
  let seen
  const env = envWith({
    fetchImpl: async url => {
      seen = url
      return jsonResponse({ items: [{ Level: 'session', Percent: 3 }] })
    },
  })
  const def = requestDef('e', {
    script: `async function (ctx) {
      const digest = await ctx.params.derived
      const data = await ctx.request({ method: "GET", url: "https://api.test/v1?d=" + digest })
      return String(data.items[0].Percent)
    }`,
  })
  const metrics = await demo.read([def], env)
  assert.match(seen, /d=900150983cd24fb0d6963f7d28e17f72/)
  assert.equal(metrics.get('e').status, 'ok')
})

test('volatile functions are not cached while deterministic calls are', async () => {
  const env = envWith()
  await demo.read([scriptDef('r', 'async function (ctx) { return String(await ctx.util.randomInt(1, 1000000)) }')], env)
  assert.equal([...env.fnCache.keys()].some(key => key.includes('randomInt')), false)
  await demo.read([scriptDef('m', 'async function (ctx) { return await ctx.util.md5("x") }')], env)
  assert.equal([...env.fnCache.keys()].some(key => key.includes('md5')), true)
})

test('a missing parameter renders the item unconfigured without a request', async () => {
  let calls = 0
  const bare = createPlatformRuntime({ id: 'bare', label: 'Bare', builtin: false, params: [] })
  const env = envOf({ fetchImpl: async () => { calls += 1; return jsonResponse({}) } })
  env.runtimesById = new Map([[bare.id, bare], [demo.id, demo]])
  const metrics = await bare.read([{
    ...requestDef('a'),
    platform: 'bare',
    script: 'async function (ctx) { return await ctx.util.md5(await ctx.params.region) }',
  }], env)
  assert.equal(calls, 0)
  assert.equal(metrics.get('a').status, 'unconfigured')
})

test('a request signer sees the resolved request and adds headers', async () => {
  let headers
  const env = envWith({
    secrets: { IC_DEMO: 's3cret' },
    fetchImpl: async (_url, init) => {
      headers = init.headers
      return jsonResponse({ items: [{ Level: 'session', Percent: 1 }] })
    },
  })
  const def = requestDef('a', {
    script: `async function (ctx) {
      const token = await ctx.params.token
      const data = await ctx.request({
        url: "https://api.test/v1/items?region=cn",
        sign: { scheme: "hmac-auth", credentials: { sk: token } }
      })
      return String(data.items[0].Percent)
    }`,
  })
  await demo.read([def], env)
  assert.equal(typeof headers['x-signature'], 'string')
  assert.equal(headers['x-signature'].length, 64)
})

test('a request failure becomes an error metric', async () => {
  const env = envWith({ fetchImpl: async () => ({ ok: false, status: 500, headers: { get: () => 'application/json' }, text: async () => '{"e":1}', body: null }) })
  const metrics = await demo.read([requestDef('a')], env)
  assert.equal(metrics.get('a').status, 'error')
})

test('script items need no request and nested functions evaluate', async () => {
  let calls = 0
  const env = envWith({ fetchImpl: async () => { calls += 1; return jsonResponse({}) } })
  const metrics = await demo.read([
    scriptDef('dice', 'async function (ctx) { return String(await ctx.util.sum(await ctx.util.randomInt(1, 10), await ctx.util.randomInt(1, 10))) }'),
    scriptDef('region', 'async function (ctx) { return String(await ctx.params.region) }'),
  ], env)
  assert.equal(calls, 0)
  assert.equal(metrics.get('dice').status, 'ok')
  assert.ok(Number(metrics.get('dice').value) >= 2 && Number(metrics.get('dice').value) <= 20)
  assert.equal(metrics.get('region').value, 'cn')
})

test('identical scripts share one evaluation per wave', async () => {
  const env = envWith()
  const script = 'async function (ctx) { return String(await ctx.util.randomInt(1, 1000000)) }'
  const metrics = await demo.read([scriptDef('a', script), scriptDef('b', script)], env)
  assert.equal(metrics.get('a').value, metrics.get('b').value)
})

test('a cross-platform script resolves the other platform parameter', async () => {
  const env = envWith()
  const metrics = await demo.read([scriptDef('host', 'async function (ctx) { const value = await ctx.platforms.system.params.hostname; return String(value) }')], env)
  assert.equal(metrics.get('host').status, 'ok')
  assert.equal(typeof metrics.get('host').value, 'string')
})

test('a color script tints the metric and failures fall back to default', async () => {
  const env = envWith()
  const colored = await demo.read([
    scriptDef('colored', 'async function (ctx) { return "ok" }', {
      colorScript: 'async function (value, ctx) { return value === "ok" ? "success" : "danger" }',
    }),
    scriptDef('broken', 'async function (ctx) { return "ok" }', {
      colorScript: 'async function (value, ctx) { throw new Error("boom") }',
    }),
    scriptDef('aliased', 'async function (ctx) { return "ok" }', {
      colorScript: 'async function (value, ctx) { return "error" }',
    }),
  ], env)
  assert.equal(colored.get('colored').color, 'success')
  assert.equal(colored.get('colored').value, 'ok')
  assert.equal(colored.get('aliased').color, 'danger')
  assert.equal(colored.get('broken').status, 'ok')
  assert.equal(colored.get('broken').color, undefined)
})

test('a value that does not fit the display form is an error', async () => {
  const env = envWith()
  const metrics = await demo.read([
    scriptDef('badText', 'async function (ctx) { return 42 }'),
    scriptDef('badBar', 'async function (ctx) { return 1.5 }', { display: { type: 'bar' } }),
    scriptDef('badGauge', 'async function (ctx) { return "62%" }', { display: { type: 'gauge' } }),
    scriptDef('badSwitch', 'async function (ctx) { return "yes" }', { display: { type: 'switch' } }),
  ], env)
  for (const id of ['badText', 'badBar', 'badGauge', 'badSwitch']) {
    assert.equal(metrics.get(id).status, 'error')
    assert.equal(metrics.get(id).error.code, 'invalid-result')
  }
})

test('a gauge value uses the same finite 0..1 ratio contract as a bar and carries its display size', async () => {
  const env = envWith()
  const metrics = await demo.read([
    scriptDef('gauge', 'async function (ctx) { return 0.62 }', { display: { type: 'gauge' } }),
    scriptDef('largeGauge', 'async function (ctx) { return 0.62 }', { display: { type: 'gauge', size: 'large' } }),
    scriptDef('over', 'async function (ctx) { return 1.2 }', { display: { type: 'gauge' } }),
  ], env)
  assert.equal(metrics.get('gauge').status, 'ok')
  assert.equal(metrics.get('gauge').value, 0.62)
  assert.equal(metrics.get('gauge').display.type, 'gauge')
  assert.equal(metrics.get('gauge').display.size, 'small')
  assert.equal(metrics.get('largeGauge').status, 'ok')
  assert.equal(metrics.get('largeGauge').value, 0.62)
  assert.equal(metrics.get('largeGauge').display.type, 'gauge')
  assert.equal(metrics.get('largeGauge').display.size, 'large')
  assert.equal(metrics.get('over').status, 'error')
  assert.equal(metrics.get('over').error.code, 'invalid-result')
})

test('live built-in entries render without executing a script', async () => {
  const env = envWith()
  const metrics = await demo.read([{ id: 'sys-clock', label: 'Time', platform: 'demo', live: 'time', display: { type: 'text' } }], env)
  assert.equal(metrics.get('sys-clock').status, 'ok')
  assert.equal(metrics.get('sys-clock').live, 'time')
})

test('the probe path returns the shaped value or a stable error', async () => {
  const env = envWith({ fetchImpl: async () => jsonResponse({ items: [{ Level: 'session', Percent: 9 }] }) })
  const ok = await demo.probe(requestDef('a'), env)
  assert.equal(ok.status, 'ok')
  assert.equal(ok.metric.value, '9')
  const bad = await demo.probe(scriptDef('b', 'async function (ctx) { return await ctx.util.sum("x", 1) }'), env)
  assert.equal(bad.status, 'error')
})
