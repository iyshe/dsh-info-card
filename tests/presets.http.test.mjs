import test from 'node:test'
import assert from 'node:assert/strict'
import { createHttpPreset } from '../src/host/presets/http.ts'

function envWith(capture, options = {}) {
  return {
    locale: 'en',
    version: '0.1.0',
    fetchPolicy: { timeoutMs: 1000, maxResponseBytes: 4096, allowHttp: false },
    resolveCredential: async ref => options.secret ?? `secret:${ref}`,
    fetchImpl: async (url, init) => {
      capture.push({ url, init })
      return new Response(JSON.stringify({ data: { balance: 12.5 } }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    },
    lookupImpl: async () => [{ address: '93.184.216.34' }],
  }
}

const platform = {
  id: 'demo', label: 'Demo', baseUrl: 'https://api.example.com',
  auth: { type: 'header', secretRef: 'DEMO_KEY', name: 'x-api-key' },
  headers: { 'x-org': '{org}' },
  params: [{ key: 'org', label: 'Org', type: 'text', value: 'acme' }],
}

const def = {
  id: 'm1', label: 'Balance', preset: 'demo',
  request: { method: 'GET', path: '/v1/credits', query: { org: '{org}' } },
  format: { kind: 'text' }, display: { type: 'text' }, extract: { value: '$.data.balance' },
}

test('the HTTP preset renders the URL, query, headers and extracts per definition', async () => {
  const preset = createHttpPreset(platform)
  const capture = []
  const metrics = await preset.read([def], envWith(capture))
  assert.equal(metrics.get('m1').status, 'ok')
  assert.equal(metrics.get('m1').text, '12.5')
  assert.equal(capture.length, 1)
  assert.notEqual(capture[0].url.indexOf('https://api.example.com/v1/credits?org=acme'), -1)
  assert.equal(capture[0].init.method, 'GET')
  assert.equal(capture[0].init.headers['x-api-key'], 'secret:DEMO_KEY')
  assert.equal(capture[0].init.headers['x-org'], 'acme')
})

test('items share a fetch only when their request definition matches', () => {
  const preset = createHttpPreset(platform)
  const base = preset.sourceKey(def)
  assert.match(base, /^http:/)
  assert.equal(base, preset.sourceKey({ ...def, id: 'm2' }), 'identical requests share a fetch')
  assert.notEqual(base, preset.sourceKey({ ...def, request: { ...def.request, path: '/v1/other' } }))
  assert.notEqual(base, preset.sourceKey({ ...def, request: { method: 'POST', path: '/v1/credits' } }))
  assert.equal(createHttpPreset({ ...platform, id: 'other' }).sourceKey(def), base, 'the scheduler prefixes the platform id')
})

test('a POST body is rendered and sent as JSON', async () => {
  const preset = createHttpPreset(platform)
  const capture = []
  const post = { ...def, request: { method: 'POST', path: '/v1/spend', body: { org: '{org}', period: '2026-12', nested: ['{org}'] } } }
  await preset.read([post], envWith(capture))
  assert.equal(capture[0].init.method, 'POST')
  assert.deepEqual(JSON.parse(capture[0].init.body), { org: 'acme', period: '2026-12', nested: ['acme'] })
})

test('an unconfigured secret or parameter reports unconfigured, not zero', async () => {
  const preset = createHttpPreset(platform)
  const noSecret = await preset.read([def], { ...envWith([]), resolveCredential: async () => undefined })
  assert.equal(noSecret.get('m1').status, 'unconfigured')
  const noParam = await preset.read([{ ...def, request: { method: 'GET', path: '/v1/credits', query: { period: '{missing}' } } }], envWith([]))
  assert.equal(noParam.get('m1').status, 'unconfigured')
})

test('an item without a request definition is unconfigured', async () => {
  const preset = createHttpPreset(platform)
  const metrics = await preset.read([{ ...def, request: undefined }], envWith([]))
  assert.equal(metrics.get('m1').status, 'unconfigured')
})

test('probe reports the response shape without extracting a value', async () => {
  const preset = createHttpPreset({ ...platform, auth: { type: 'none' } })
  const result = await preset.probe({ ...def, extract: undefined }, envWith([]))
  assert.equal(result.status, 'ok')
  assert.deepEqual(result.shape, { data: { balance: 'number' } })
  assert.equal('metric' in result, false)
})

test('a failing request reports a stable error code', async () => {
  const preset = createHttpPreset({ ...platform, auth: { type: 'none' } })
  const env = {
    ...envWith([]),
    fetchImpl: async () => new Response('nope', { status: 500, headers: { 'content-type': 'text/plain' } }),
  }
  const metrics = await preset.read([def], env)
  assert.equal(metrics.get('m1').status, 'error')
  assert.equal(metrics.get('m1').error.code, 'http-error')
})