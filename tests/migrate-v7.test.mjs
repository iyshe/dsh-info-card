import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { migrateDataV7, migrateDefV7, migratePlatformV7 } from '../src/host/core/migrate-v7.ts'
import { validateScripts } from '../src/host/core/validate.ts'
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

function migrationEnv(fetchImpl, options = {}) {
  return {
    processEnv: options.processEnv ?? {},
    resolveCredential: async ref => options.secrets?.[ref],
    fetchPolicy: { timeoutMs: 5000, maxResponseBytes: 65536, allowHttp: false },
    fetchImpl,
    lookupImpl: async () => [{ address: '93.184.216.34' }],
    paramCache: new Map(),
    fnCache: new Map(),
    requestCache: new Map(),
  }
}

test('v7 migration backs up, converts parameters and definitions, and is idempotent', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'info-card-v7-'))
  const legacy = {
    version: 6,
    settings: { timeoutMs: 8000, maxResponseBytes: 262144, allowHttp: false },
    platforms: [{
      id: 'demo',
      label: 'Demo',
      params: [
        { key: 'region', label: 'Region', type: 'text', value: 'cn' },
        { key: 'digest', label: 'Digest', type: 'expression', expression: '$md5($demo.region)' },
      ],
    }],
    defs: [
      {
        id: 'plain', label: 'Plain', platform: 'demo',
        value: { kind: 'expression', expression: '$md5("abc")' },
        format: { kind: 'text' }, display: { type: 'text', options: {} },
      },
      {
        id: 'link', label: 'Link', platform: 'demo',
        format: { kind: 'link' }, display: { type: 'link', options: {} },
        link: { url: 'https://example.test/usage' },
      },
      {
        id: 'requested', label: 'Requested', platform: 'demo',
        value: { kind: 'request', method: 'GET', url: 'https://api.test/v1/items?region={param:region}&key={env:API_KEY}', headers: { accept: 'application/json' }, acceptTextJson: true },
        extract: { value: '$.items[?Level=session].Percent' },
        format: { kind: 'percent' }, display: { type: 'bar', options: { decimals: 1, showReset: true } },
        refresh: { intervalSec: 120 },
      },
    ],
    seedRefs: [],
  }
  writeFileSync(join(dir, 'metrics.json'), JSON.stringify(legacy, null, 2))
  writeFileSync(join(dir, 'layout.json'), JSON.stringify({
    version: 2, revision: 3, zones: {},
    cards: [{ id: 'c1', zone: 'top-right', rows: [{ cells: [{ metric: 'plain' }, { metric: 'requested' }] }] }],
  }))

  const report = migrateDataV7(dir)
  assert.equal(report.migrated, true)
  assert.equal(existsSync(join(dir, 'metrics.pre-v7.json')), true)
  assert.equal(existsSync(join(dir, 'layout.pre-v7.json')), true)
  const migrated = JSON.parse(readFileSync(join(dir, 'metrics.json'), 'utf8'))
  assert.equal(migrated.version, 7)
  assert.equal(migrated.platforms[0].params[1].type, 'script')
  assert.equal(migrated.platforms[0].params[1].expression, undefined)
  assert.equal(typeof migrated.platforms[0].params[1].script, 'string')
  for (const def of migrated.defs) {
    assert.equal(def.value, undefined)
    assert.equal(def.format, undefined)
    assert.equal(def.extract, undefined)
    assert.equal(def.link, undefined)
    assert.equal(def.display.options, undefined)
    assert.deepEqual(await validateScripts(def), { ok: true }, def.id)
  }
  assert.equal(migrated.defs.find(def => def.id === 'requested').refresh.intervalSec, 120)
  assert.equal(migrated.defs.find(def => def.id === 'link').display.type, 'text')
  const layout = JSON.parse(readFileSync(join(dir, 'layout.json'), 'utf8'))
  assert.equal(layout.cards[0].rows[0].cells[1].metric, 'requested')

  const hash = createHash('sha256').update(readFileSync(join(dir, 'metrics.json'))).digest('hex')
  assert.deepEqual(migrateDataV7(dir), { migrated: false, failed: 0 })
  assert.equal(createHash('sha256').update(readFileSync(join(dir, 'metrics.json'))).digest('hex'), hash)
})

test('migrated definitions execute with their old display semantics', async () => {
  const legacy = (id, value, format, display, extra = {}) => ({
    id, label: id, platform: 'demo', value, format, display, ...extra,
  })
  const defs = [
    legacy('text', { kind: 'expression', expression: '$md5("abc")' }, { kind: 'text' }, { type: 'text' }),
    legacy('template', { kind: 'expression', expression: '$sum(1, 2)' }, { kind: 'text', template: '{value} tokens' }, { type: 'text' }),
    legacy('count', { kind: 'expression', expression: '$sum(1200, 0)' }, { kind: 'count', unit: 'pts' }, { type: 'text' }),
    legacy('currency', { kind: 'expression', expression: '$sum(1234.5, 0)' }, { kind: 'currency', currency: 'USD', symbol: '$' }, { type: 'text' }),
    legacy('boolean', { kind: 'expression', expression: 'true' }, { kind: 'boolean' }, { type: 'badge', options: { onLabel: 'YES', offLabel: 'NO' } }),
    legacy('linkdef', undefined, { kind: 'link' }, { type: 'link' }, { link: { url: 'https://example.test/usage' } }),
    legacy('requestpct', {
      kind: 'request', method: 'GET', url: 'https://api.test/v1/items',
    }, { kind: 'percent' }, { type: 'bar' }, {
      extract: { value: '$.items[0].used', limit: '$.items[0].limit' },
    }),
    legacy('requestbool', {
      kind: 'request', method: 'GET', url: 'https://api.test/v1/items',
    }, { kind: 'boolean' }, { type: 'switch' }, {
      extract: { value: '$.items[0].enabled' },
    }),
    legacy('requestcurrency', {
      kind: 'request', method: 'GET', url: 'https://api.test/v1/items?region={param:region}',
    }, { kind: 'currency' }, { type: 'badge' }, {
      extract: { value: '$.items[0].value', currency: '$.items[0].currency', derive: 'value' },
    }),
    legacy('requestsum', {
      kind: 'request', method: 'GET', url: 'https://api.test/v1/items',
    }, { kind: 'count' }, { type: 'text' }, {
      extract: { value: '$.numbers', derive: 'sum' },
    }),
    legacy('requestremaining', {
      kind: 'request', method: 'GET', url: 'https://api.test/v1/items',
    }, { kind: 'tokens' }, { type: 'text' }, {
      extract: { value: '$.used', limit: '$.total', derive: 'remaining' },
    }),
    legacy('requestremainingpct', {
      kind: 'request', method: 'GET', url: 'https://api.test/v1/items',
    }, { kind: 'percent' }, { type: 'bar' }, {
      extract: { value: '$.used', limit: '$.total', derive: 'remainingPercent' },
    }),
  ]
  const platform = migratePlatformV7({
    id: 'demo', label: 'Demo',
    params: [
      { key: 'region', label: 'Region', type: 'text', value: 'cn' },
      { key: 'digest', label: 'Digest', type: 'expression', expression: '$md5($demo.region)' },
    ],
  }).platform
  assert.equal(typeof platform.params[1].script, 'string')
  const migrated = defs.map(def => migrateDefV7(def))
  for (const result of migrated) {
    assert.equal(result.failed, false, result.def.id)
    assert.deepEqual(await validateScripts(result.def), { ok: true }, result.def.id)
  }
  const runtime = createPlatformRuntime(platform)
  const env = migrationEnv(async () => jsonResponse({
    items: [{ used: 42, limit: 100, enabled: true, value: 12.5, currency: 'USD' }],
    numbers: [1, 2, 3],
    used: 30,
    total: 100,
  }), { processEnv: { API_KEY: 'secret' } })
  env.runtimesById = new Map([[runtime.id, runtime]])
  const metrics = await runtime.read(migrated.map(result => result.def), env)
  const value = id => metrics.get(id).value
  assert.equal(value('text'), '900150983cd24fb0d6963f7d28e17f72')
  assert.equal(value('template'), '3 tokens')
  assert.equal(value('count'), '1200 pts')
  assert.equal(value('currency'), '$1,234.50')
  assert.equal(value('boolean'), 'YES')
  assert.equal(value('linkdef'), 'https://example.test/usage')
  assert.equal(value('requestpct'), 0.42)
  assert.equal(value('requestbool'), true)
  assert.match(value('requestcurrency'), /12\.50/)
  assert.equal(value('requestsum'), '6')
  assert.equal(value('requestremaining'), '70')
  assert.equal(value('requestremainingpct'), 0.7)
})

test('migrated expressions preserve missing-env failures and cross-platform reads', async () => {
  const { def } = migrateDefV7({
    id: 'envread', label: 'Env read', platform: 'demo',
    value: { kind: 'expression', expression: '$env.MISSING_VALUE' },
    format: { kind: 'text' }, display: { type: 'text' },
  })
  assert.deepEqual(await validateScripts(def), { ok: true })
  const platform = migratePlatformV7({
    id: 'demo', label: 'Demo',
    params: [
      { key: 'own', label: 'Own', type: 'expression', expression: '$env.OWN_VALUE' },
    ],
  }).platform
  const runtime = createPlatformRuntime(platform)
  const env = migrationEnv(async () => jsonResponse({}))
  env.runtimesById = new Map([[runtime.id, runtime]])
  const metrics = await runtime.read([def], env)
  assert.equal(metrics.get('envread').status, 'unconfigured')
  assert.equal(metrics.get('envread').reason, 'missing-env')
  const param = await runtime.read([{
    id: 'ownread', label: 'Own', platform: 'demo',
    script: 'async function (ctx) { return await ctx.params.own }',
    display: { type: 'text' },
  }], { ...env, runtimesById: new Map([[runtime.id, runtime]]) })
  assert.equal(param.get('ownread').status, 'unconfigured')
  assert.equal(param.get('ownread').reason, 'missing-env')
})

test('legacy weather expressions become request-based scripts', async () => {
  const { def, failed } = migrateDefV7({
    id: 'legacy-weather', label: 'Legacy weather', platform: 'demo',
    value: { kind: 'expression', expression: '$weather(city: "上海", metric: "humidity")' },
    format: { kind: 'text' }, display: { type: 'text' },
  })
  assert.equal(failed, false)
  assert.match(def.script, /ctx\.request\(/)
  assert.doesNotMatch(def.script, /ctx\.weather/)
  assert.deepEqual(await validateScripts(def), { ok: true })
  const platform = { id: 'demo', label: 'Demo', params: [] }
  const runtime = createPlatformRuntime(platform)
  const env = migrationEnv(async () => jsonResponse({ current_condition: [{ humidity: '55' }], weather: [] }))
  env.runtimesById = new Map([[runtime.id, runtime]])
  const metrics = await runtime.read([def], env)
  assert.equal(metrics.get('legacy-weather').value, '55%')
})

test('Ark usage expressions migrate to the integration namespace', () => {
  const { def, failed } = migrateDefV7({
    id: 'legacy-ark', label: 'Legacy Ark', platform: 'demo',
    value: { kind: 'expression', expression: '$arkUsage(window: "session").value' },
    format: { kind: 'text' }, display: { type: 'text' },
  })
  assert.equal(failed, false)
  assert.match(def.script, /ctx\.integration\.ark\.codingPlanUsage\("session"/)
  assert.doesNotMatch(def.script, /ctx\.arkUsage/)
})

test('unsupported legacy shapes keep their id and report migration-failed', async () => {
  const result = migrateDefV7({
    id: 'legacy-shape', label: 'Legacy', platform: 'demo',
    value: { kind: 'mystery' }, display: { type: 'text' },
  })
  assert.equal(result.failed, true)
  assert.equal(result.def.id, 'legacy-shape')
  assert.deepEqual(await validateScripts(result.def), { ok: true })
  const runtime = createPlatformRuntime({ id: 'demo', label: 'Demo', builtin: false, params: [] })
  const env = migrationEnv(async () => jsonResponse({}))
  env.runtimesById = new Map([[runtime.id, runtime]])
  const metrics = await runtime.read([result.def], env)
  assert.equal(metrics.get('legacy-shape').status, 'error')
  assert.equal(metrics.get('legacy-shape').error.code, 'migration-failed')
})

test('migrated requests preserve URL/header/query/body templates and signers', async () => {
  const result = migrateDefV7({
    id: 'templated', label: 'Templated', platform: 'demo',
    value: {
      kind: 'request',
      method: 'POST',
      url: 'https://api.test/v1/{param:region}?static=1',
      headers: { 'X-Key': '{env:API_KEY}' },
      query: { q: '{param:region}' },
      body: { region: '{param:region}', key: '{env:API_KEY}' },
      acceptTextJson: true,
    },
    extract: { value: '$.ok' },
    format: { kind: 'text' },
    display: { type: 'text' },
    sign: { scheme: 'basic', credentials: { sk: 'token' }, options: { label: '{param:region}' } },
  })
  assert.equal(result.failed, false)
  assert.deepEqual(await validateScripts(result.def), { ok: true })
  const platform = migratePlatformV7({
    id: 'demo', label: 'Demo',
    params: [
      { key: 'region', label: 'Region', type: 'text', value: 'cn' },
      { key: 'token', label: 'Token', type: 'secret', ref: 'IC_DEMO' },
    ],
  }).platform
  const runtime = createPlatformRuntime(platform)
  let seen
  const env = migrationEnv(async (url, init) => {
    seen = { url, init }
    return {
      ok: true,
      status: 200,
      headers: { get: name => (String(name).toLowerCase() === 'content-type' ? 'text/plain' : null) },
      text: async () => JSON.stringify({ ok: 'yes' }),
      body: null,
    }
  }, { processEnv: { API_KEY: 'top-secret' }, secrets: { IC_DEMO: 's3cret' } })
  env.runtimesById = new Map([[runtime.id, runtime]])
  const metrics = await runtime.read([result.def], env)
  assert.equal(metrics.get('templated').value, 'yes')
  assert.equal(seen.url, 'https://api.test/v1/cn?static=1&q=cn')
  assert.equal(seen.init.headers['x-key'], 'top-secret')
  assert.equal(seen.init.headers.authorization, `Basic ${Buffer.from('s3cret').toString('base64')}`)
  assert.deepEqual(JSON.parse(seen.init.body), { region: 'cn', key: 'top-secret' })
})
