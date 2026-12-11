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
  interfaces: [{
    id: 'credits', label: 'Credits', method: 'GET', path: '/v1/credits',
    query: { period: '{period}' },
    fields: [{ id: 'period', label: 'Period', type: 'text' }],
  }],
}

const def = {
  id: 'm1', label: 'Balance', preset: 'demo', interface: 'credits',
  fields: { period: '2026-12' },
  format: { kind: 'text' }, display: { type: 'text' }, extract: { value: '$.data.balance' },
}

test('the HTTP preset renders the URL, query, headers and extracts per definition', async () => {
  const preset = createHttpPreset(platform)
  const capture = []
  const metrics = await preset.read([def], envWith(capture))
  assert.equal(metrics.get('m1').status, 'ok')
  assert.equal(metrics.get('m1').text, '12.5')
  assert.equal(capture.length, 1)
  assert.equal(capture[0].url, 'https://api.example.com/v1/credits?period=2026-12')
  assert.equal(capture[0].init.method, 'GET')
  assert.equal(capture[0].init.headers['x-api-key'], 'secret:DEMO_KEY')
  assert.equal(capture[0].init.headers['x-org'], 'acme')
})

test('the source key separates interfaces and parameter sets', () => {
  const preset = createHttpPreset(platform)
  const base = preset.sourceKey(def)
  assert.match(base, /^credits\|/)
  assert.notEqual(base, preset.sourceKey({ ...def, fields: { period: '2026-11' } }))
  assert.equal(createHttpPreset({ ...platform, id: 'other' }).sourceKey(def), base, 'the scheduler prefixes the platform id')
})

test('a POST body is rendered and sent as JSON', async () => {
  const post = {
    ...platform,
    interfaces: [{
      id: 'spend', label: 'Spend', method: 'POST', path: '/v1/spend',
      body: { org: '{org}', period: '{period}', nested: ['{org}'] },
      fields: [{ id: 'period', label: 'Period', type: 'text' }],
    }],
  }
  const preset = createHttpPreset(post)
  const capture = []
  await preset.read([{ ...def, interface: 'spend' }], envWith(capture))
  assert.equal(capture[0].init.method, 'POST')
  assert.deepEqual(JSON.parse(capture[0].init.body), { org: 'acme', period: '2026-12', nested: ['acme'] })
})

test('an unconfigured secret or parameter reports unconfigured, not zero', async () => {
  const preset = createHttpPreset(platform)
  const noSecret = await preset.read([def], { ...envWith([]), resolveCredential: async () => undefined })
  assert.equal(noSecret.get('m1').status, 'unconfigured')
  const noParam = await preset.read([{ ...def, fields: {} }], envWith([]))
  assert.equal(noParam.get('m1').status, 'unconfigured')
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