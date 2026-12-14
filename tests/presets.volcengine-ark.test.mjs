import test from 'node:test'
import assert from 'node:assert/strict'
import {
  createVolcengineArkPreset,
  volcengineArkPlatformType,
  VOLCENGINE_ARK_ID,
} from '../src/host/presets/volcengine-ark.ts'

const platform = {
  id: 'ark',
  label: 'Ark',
  kind: 'adapter',
  adapter: VOLCENGINE_ARK_ID,
  baseUrl: 'https://open.volcengineapi.com',
  auth: { type: 'secret', secretRef: 'IC_ark' },
  params: [
    { key: 'region', label: 'Region', type: 'select', options: ['cn-beijing'], value: 'cn-beijing' },
    { key: 'accessKeyId', label: 'AccessKey ID', type: 'text', value: 'AKLTexample' },
  ],
}

const def = (window, measure = 'used') => ({
  id: `ark-${window}`,
  label: window,
  preset: 'ark',
  interface: 'coding-plan',
  fields: { window, measure },
  format: { kind: 'percent' },
  display: { type: 'bar', options: {} },
  extract: { value: '$' },
})

const reply = {
  ResponseMetadata: { RequestId: 'r1' },
  Result: {
    Status: 'ok',
    QuotaUsage: [
      { Level: 'session', Percent: 10.5, ResetTimestamp: 1758100000 },
      { Level: 'weekly', Percent: 20.25, ResetTimestamp: 1758200000 },
      { Level: 'monthly', Percent: '30.75', ResetTimestamp: 1758300000 },
    ],
  },
}

function envWith(payload, options = {}) {
  const { status = 200, onRequest } = options
  const credential = Object.prototype.hasOwnProperty.call(options, 'credential')
    ? options.credential
    : 'c2VjcmV0LWV4YW1wbGU='
  return {
    locale: 'en',
    resolveCredential: async () => credential,
    fetchPolicy: { timeoutMs: 5000, maxResponseBytes: 262_144, allowHttp: false },
    lookupImpl: async () => [{ address: '93.184.216.34' }],
    fetchImpl: async (url, init) => {
      onRequest?.(url, init)
      return new Response(JSON.stringify(payload), { status, headers: { 'content-type': 'application/json' } })
    },
  }
}

test('the platform type declares the fixed connection and three windows', () => {
  assert.equal(volcengineArkPlatformType.id, VOLCENGINE_ARK_ID)
  assert.equal(volcengineArkPlatformType.connection.baseUrl, 'https://open.volcengineapi.com')
  assert.deepEqual(volcengineArkPlatformType.connection.fields.map(field => [field.id, field.target]),
    [['region', 'param'], ['accessKeyId', 'param'], ['secretAccessKey', 'secret']])
  const readout = volcengineArkPlatformType.interfaces.find(entry => entry.id === 'coding-plan')
  assert.equal(readout.shaped, true)
  assert.deepEqual(readout.fields.map(field => field.id), ['window', 'measure'])
  assert.equal(readout.defaults.format.kind, 'percent')
  assert.equal(readout.defaults.display.type, 'bar')
})

test('the three windows share one signed request', async () => {
  let calls = 0
  let seen
  const preset = createVolcengineArkPreset(platform)
  const env = envWith(reply, { onRequest: (url, init) => { calls += 1; seen = { url, init } } })
  const metrics = await preset.read([def('session'), def('weekly'), def('monthly')], env)
  assert.equal(calls, 1, 'one request serves every window of the platform')
  assert.deepEqual(metrics.get('ark-session').percent, 10.5)
  assert.equal(metrics.get('ark-session').resetsAt, 1_758_100_000_000)
  assert.equal(metrics.get('ark-monthly').percent, 30.75)
  assert.equal(seen.init.method, 'POST')
  assert.equal(seen.init.body, '{}')
  assert.match(seen.url, /Action=GetCodingPlanUsage/)
  assert.match(seen.url, /Version=2024-01-01/)
  assert.match(seen.init.headers.authorization, /^HMAC-SHA256 Credential=AKLTexample\//)
  assert.equal(seen.init.headers['x-dsh-auth-token'], undefined, 'the ARK inference key is never used')
})

test('the source key groups the windows but separates platforms', () => {
  const first = createVolcengineArkPreset(platform)
  const second = createVolcengineArkPreset({ ...platform, id: 'ark-2' })
  assert.equal(first.sourceKey(def('session')), first.sourceKey(def('monthly')))
  assert.notEqual(first.sourceKey(def('session')), second.sourceKey(def('session')))
})

test('a missing AK or Secret is unconfigured and sends nothing', async () => {
  let calls = 0
  const preset = createVolcengineArkPreset(platform)
  const noAk = { ...platform, params: [{ key: 'region', label: 'Region', type: 'text', value: 'cn-beijing' }] }
  const first = await createVolcengineArkPreset(noAk).read([def('session')], envWith(reply, { onRequest: () => { calls += 1 } }))
  assert.equal(first.get('ark-session').status, 'unconfigured')
  assert.equal(first.get('ark-session').reason, 'no-credentials')
  const noSecret = await preset.read([def('session')], envWith(reply, { credential: undefined, onRequest: () => { calls += 1 } }))
  assert.equal(noSecret.get('ark-session').status, 'unconfigured')
  assert.equal(calls, 0)
})

test('a permission or signature failure is a stable error, never zero', async () => {
  const denied = await createVolcengineArkPreset(platform).read([def('session')], envWith(
    { ResponseMetadata: { Error: { Code: 'AccessDenied', Message: 'no Ark permission' } } }, { status: 403 },
  ))
  assert.equal(denied.get('ark-session').status, 'error')
  assert.equal(denied.get('ark-session').error.code, 'ark-access-denied')

  const signature = await createVolcengineArkPreset(platform).read([def('session')], envWith(
    { ResponseMetadata: { Error: { Code: 'SignatureDoesNotMatch', Message: 'mismatch' } } }, { status: 401 },
  ))
  assert.equal(signature.get('ark-session').error.code, 'ark-signature')
  assert.equal(signature.get('ark-session').value, undefined)
})

test('a successful reply without a plan is unconfigured, not 0%', async () => {
  const preset = createVolcengineArkPreset(platform)
  const metrics = await preset.read([def('session')], envWith({ Result: { QuotaUsage: [] } }))
  assert.equal(metrics.get('ark-session').status, 'unconfigured')
  assert.equal(metrics.get('ark-session').reason, 'no-plan')
  assert.equal(metrics.get('ark-session').percent, undefined)
})

test('a window absent from the reply is unconfigured for that item only', async () => {
  const preset = createVolcengineArkPreset(platform)
  const single = { Result: { QuotaUsage: [{ Level: 'session', Percent: 5 }] } }
  const metrics = await preset.read([def('session'), def('weekly')], envWith(single))
  assert.equal(metrics.get('ark-session').status, 'ok')
  assert.equal(metrics.get('ark-weekly').status, 'unconfigured')
  assert.equal(metrics.get('ark-weekly').reason, 'no-window')
})

test('the measure field can show the remaining share', async () => {
  const preset = createVolcengineArkPreset(platform)
  const metrics = await preset.read([def('weekly', 'remaining')], envWith(reply))
  assert.equal(metrics.get('ark-weekly').percent, 79.75)
})

test('probe reads one window and reports its value', async () => {
  const preset = createVolcengineArkPreset(platform)
  const probe = await preset.probe(def('session'), envWith(reply))
  assert.equal(probe.status, 'ok')
  assert.equal(probe.metric.percent, 10.5)
})

test('the status hook follows the stored connection', async () => {
  const preset = createVolcengineArkPreset(platform)
  assert.equal(await preset.statusHook(envWith(reply)), 'ready')
  assert.equal(await preset.statusHook(envWith(reply, { credential: undefined })), 'missing-credentials')
  assert.equal(await preset.statusHook({ resolveCredential: async () => undefined }), 'missing-credentials')
})

test('a readout that no longer exists is unconfigured and sends nothing', async () => {
  let calls = 0
  const preset = createVolcengineArkPreset(platform)
  const metric = (await preset.read([{ ...def('session'), interface: 'gone' }], envWith(reply, {
    onRequest: () => { calls += 1 },
  }))).get('ark-session')
  assert.equal(metric.status, 'unconfigured')
  assert.equal(metric.reason, 'unknown-readout')
  assert.equal(calls, 0)
})
