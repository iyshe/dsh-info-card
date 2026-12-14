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
  }
}

const platform = {
  id: 'demo',
  label: 'Demo',
  builtin: false,
  params: [
    { key: 'region', label: 'Region', type: 'text', value: 'cn' },
    { key: 'token', label: 'Token', type: 'secret', ref: 'IC_DEMO' },
    { key: 'derived', label: 'Derived', type: 'expression', expression: '$md5("abc")' },
  ],
}
const demo = createPlatformRuntime(platform)
const system = createPlatformRuntime({
  id: 'system',
  label: 'System',
  builtin: true,
  params: [{ key: 'hostname', label: 'Hostname', type: 'expression', expression: '$hostInfo(field: "hostname")' }],
})

function envWith(options = {}) {
  const env = envOf(options)
  env.runtimesById = new Map([[demo.id, demo], [system.id, system]])
  return env
}

function requestDef(id, extra = {}) {
  return {
    id,
    label: id,
    platform: 'demo',
    value: { kind: 'request', method: 'GET', url: 'https://api.test/v1/items?region={param:region}' },
    extract: { value: '$.items[?Level=session].Percent' },
    format: { kind: 'count' },
    display: { type: 'text' },
    ...extra,
  }
}

function expressionDef(id, expression, extra = {}) {
  return {
    id,
    label: id,
    platform: 'demo',
    value: { kind: 'expression', expression },
    format: { kind: 'count' },
    display: { type: 'text' },
    ...extra,
  }
}

test('two items with the same request share one fetch', async () => {
  let calls = 0
  const env = envWith({ fetchImpl: async () => { calls += 1; return jsonResponse({ items: [{ Level: 'session', Percent: 42 }] }) } })
  const metrics = await demo.read([requestDef('a'), requestDef('b')], env)
  assert.equal(calls, 1)
  assert.equal(metrics.get('a').status, 'ok')
  assert.equal(metrics.get('a').value, 42)
  assert.equal(metrics.get('b').value, 42)
})

test('a request template resolves platform parameters and extracts a selector', async () => {
  let seen
  const env = envWith({
    fetchImpl: async url => {
      seen = url
      return jsonResponse({ items: [{ Level: 'weekly', Percent: 7 }, { Level: 'session', Percent: 42 }] })
    },
  })
  const metrics = await demo.read([requestDef('a')], env)
  assert.match(seen, /region=cn/)
  assert.equal(metrics.get('a').value, 42)
})

test('a request template can reference an expression parameter', async () => {
  let seen
  const env = envWith({
    fetchImpl: async url => {
      seen = url
      return jsonResponse({ items: [{ Level: 'session', Percent: 3 }] })
    },
  })
  const def = requestDef('e', { value: { kind: 'request', method: 'GET', url: 'https://api.test/v1?d={param:derived}' } })
  const metrics = await demo.read([def], env)
  assert.match(seen, /d=900150983cd24fb0d6963f7d28e17f72/)
  assert.equal(metrics.get('e').status, 'ok')
})

test('volatile functions are not cached while deterministic calls are', async () => {
  const env = envWith()
  await demo.read([expressionDef('r', '$randomInt(1, 1000000)')], env)
  assert.equal([...env.fnCache.keys()].some(key => key.includes('randomInt')), false)
  await demo.read([expressionDef('m', '$md5("x")')], env)
  assert.equal([...env.fnCache.keys()].some(key => key.includes('md5')), true)
})

test('a missing parameter renders the item unconfigured without a request', async () => {
  let calls = 0
  const bare = createPlatformRuntime({ id: 'bare', label: 'Bare', builtin: false, params: [] })
  const env = envOf({ fetchImpl: async () => { calls += 1; return jsonResponse({}) } })
  env.runtimesById = new Map([[bare.id, bare], [demo.id, demo]])
  const metrics = await bare.read([{ ...requestDef('a'), platform: 'bare' }], env)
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
  const def = requestDef('a', { sign: { scheme: 'hmac-auth', credentials: { sk: 'token' } } })
  await demo.read([def], env)
  assert.equal(typeof headers['x-signature'], 'string')
  assert.equal(headers['x-signature'].length, 64)
})

test('a request failure becomes an error metric', async () => {
  const env = envWith({ fetchImpl: async () => ({ ok: false, status: 500, headers: { get: () => 'application/json' }, text: async () => '{"e":1}', body: null }) })
  const metrics = await demo.read([requestDef('a')], env)
  assert.equal(metrics.get('a').status, 'error')
})

test('expression items need no request and nested functions evaluate', async () => {
  let calls = 0
  const env = envWith({ fetchImpl: async () => { calls += 1; return jsonResponse({}) } })
  const metrics = await demo.read([
    expressionDef('dice', '$sum($randomInt(1, 10), $randomInt(1, 10))'),
    expressionDef('region', '$demo.region', { format: { kind: 'text' } }),
  ], env)
  assert.equal(calls, 0)
  assert.equal(metrics.get('dice').status, 'ok')
  assert.ok(metrics.get('dice').value >= 2 && metrics.get('dice').value <= 20)
  assert.equal(metrics.get('region').text, 'cn')
})

test('identical expressions share one evaluation per wave', async () => {
  const env = envWith()
  const metrics = await demo.read([
    expressionDef('a', '$randomInt(1, 1000000)'),
    expressionDef('b', '$randomInt(1, 1000000)'),
  ], env)
  assert.equal(metrics.get('a').value, metrics.get('b').value)
})

test('a cross-platform expression resolves the other platform parameter', async () => {
  const env = envWith()
  const metrics = await demo.read([expressionDef('host', '$system.hostname', { format: { kind: 'text' } })], env)
  assert.equal(metrics.get('host').status, 'ok')
  assert.equal(typeof metrics.get('host').text, 'string')
})

test('a missing function field is unconfigured, not zero', async () => {
  const env = envWith()
  const def = expressionDef('w', '$weather(city: "", metric: "current-temp")', { format: { kind: 'text' } })
  const metrics = await demo.read([def], env)
  assert.equal(metrics.get('w').status, 'unconfigured')
})

test('the probe path returns the shaped value or a stable error', async () => {
  const env = envWith({ fetchImpl: async () => jsonResponse({ items: [{ Level: 'session', Percent: 9 }] }) })
  const ok = await demo.probe(requestDef('a'), env)
  assert.equal(ok.status, 'ok')
  assert.equal(ok.metric.value, 9)
  const bad = await demo.probe(expressionDef('b', '$sum("x", 1)'), env)
  assert.equal(bad.status, 'error')
})
