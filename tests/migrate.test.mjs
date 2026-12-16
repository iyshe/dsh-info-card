import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { migrateDataV2, migrateDataV3, migrateDataV4, migrateDataV5, migrateDataV6 } from '../src/host/core/migrate.ts'

function writeV1(dir) {
  writeFileSync(join(dir, 'metrics.json'), JSON.stringify({
    version: 1,
    settings: { refreshMinIntervalMs: 180_000, timeoutMs: 8000, allowHttp: false },
    defs: [
      {
        id: 'keep', label: 'Time', preset: 'system', interface: 'clock', fields: { mode: 'time', nope: 'x' },
        format: { kind: 'text', live: 'time' }, display: { type: 'text' }, extract: { value: '$' },
      },
      {
        id: 'custom-1', label: 'Old', preset: 'custom', interface: 'http', fields: {},
        format: { kind: 'text' }, display: { type: 'text' }, extract: { value: '$' },
        request: { url: 'https://example.com/a', method: 'GET', auth: { type: 'none' } },
      },
      {
        id: 'volc', label: 'Volc', preset: 'system', interface: 'public-ip', fields: { nope: 'x' },
        format: { kind: 'link' }, display: { type: 'link' }, link: { url: 'https://example.com/usage' },
      },
    ],
    seeded: true,
  }))
  writeFileSync(join(dir, 'layout.json'), JSON.stringify({
    version: 1,
    revision: 7,
    zones: { 'top-right': { offsetX: 16, offsetY: 16 } },
    cards: [
      { id: 'c1', zone: 'top-right', metrics: ['keep', 'custom-1'], layout: 'rows' },
      { id: 'c2', zone: 'top-right', metrics: ['custom-1'], layout: 'rows' },
      { id: 'c3', zone: 'top-right', metrics: ['volc'], layout: 'inline' },
    ],
    seeded: true,
  }))
}

test('migration removes custom metadata, keeps the archive and normalizes cards', () => {
  const dir = mkdtempSync(join(tmpdir(), 'info-card-migrate-'))
  writeV1(dir)
  const report = migrateDataV2(dir)
  assert.deepEqual(report, { migrated: true, customCount: 1, removedCards: 1 })

  const metrics = JSON.parse(readFileSync(join(dir, 'metrics.json'), 'utf8'))
  assert.equal(metrics.version, 2)
  assert.deepEqual(metrics.defs.map(def => def.id), ['keep', 'volc'])
  assert.deepEqual(metrics.defs[0].fields, { mode: 'time', nope: 'x' }, 'v2 keeps the stored fields it cannot attribute')
  assert.deepEqual(metrics.defs[1].fields, { nope: 'x' }, 'v2 keeps fields it cannot attribute')
  assert.equal(Object.prototype.hasOwnProperty.call(metrics.settings, 'refreshMinIntervalMs'), false)
  assert.equal(metrics.seeded, true)

  const archive = JSON.parse(readFileSync(join(dir, 'legacy-custom.json'), 'utf8'))
  assert.deepEqual(archive.defs.map(def => def.id), ['custom-1'])
  assert.equal(archive.defs[0].request.url, 'https://example.com/a')

  const backups = ['metrics.pre-platforms.json', 'layout.pre-platforms.json']
  for (const file of backups) {
    assert.ok(existsSync(join(dir, file)), `${file} exists`)
    assert.equal(JSON.parse(readFileSync(join(dir, file), 'utf8')).version, 1)
  }

  const layout = JSON.parse(readFileSync(join(dir, 'layout.json'), 'utf8'))
  assert.equal(layout.version, 2)
  assert.deepEqual(layout.cards.map(card => card.id), ['c1', 'c3'])
  assert.deepEqual(layout.cards[0].rows, [{ cells: [{ metric: 'keep' }] }])
  assert.deepEqual(layout.cards[1].rows, [{ cells: [{ metric: 'volc' }] }])
  assert.equal(Object.prototype.hasOwnProperty.call(layout.cards[0], 'metrics'), false)
})

test('migration is idempotent: a second run changes nothing', () => {
  const dir = mkdtempSync(join(tmpdir(), 'info-card-migrate-'))
  writeV1(dir)
  migrateDataV2(dir)
  const files = ['metrics.json', 'layout.json', 'legacy-custom.json']
  const before = files.map(file => readFileSync(join(dir, file), 'utf8'))
  const second = migrateDataV2(dir)
  assert.equal(second.migrated, false)
  assert.deepEqual(files.map(file => readFileSync(join(dir, file), 'utf8')), before)
})

test('a fresh directory is untouched', () => {
  const dir = mkdtempSync(join(tmpdir(), 'info-card-migrate-'))
  const report = migrateDataV2(dir)
  assert.equal(report.migrated, false)
  assert.equal(existsSync(join(dir, 'metrics.json')), false)
  assert.equal(existsSync(join(dir, 'legacy-custom.json')), false)
})

test('migration without custom definitions still normalizes the layout', () => {
  const dir = mkdtempSync(join(tmpdir(), 'info-card-migrate-'))
  writeFileSync(join(dir, 'metrics.json'), JSON.stringify({ version: 1, settings: {}, defs: [], seeded: true }))
  writeFileSync(join(dir, 'layout.json'), JSON.stringify({
    version: 1,
    revision: 2,
    zones: {},
    cards: [{ id: 'c1', zone: 'top-right', metrics: ['a', 'b'], layout: 'inline' }],
  }))
  const report = migrateDataV2(dir)
  assert.deepEqual(report, { migrated: true, customCount: 0, removedCards: 0 })
  const layout = JSON.parse(readFileSync(join(dir, 'layout.json'), 'utf8'))
  assert.deepEqual(layout.cards[0].rows, [{ cells: [{ metric: 'a' }, { metric: 'b' }] }])
  assert.equal(existsSync(join(dir, 'legacy-custom.json')), false)
})
test('migration v3 moves each interface request into the metadata item', () => {
  const dir = mkdtempSync(join(tmpdir(), 'info-card-v3-'))
  writeFileSync(join(dir, 'metrics.json'), JSON.stringify({
    version: 2,
    settings: { timeoutMs: 8000, allowHttp: false },
    platforms: [{
      id: 'quotes', label: 'Quotes', baseUrl: 'https://api.example.com',
      auth: { type: 'none' },
      params: [{ key: 'region', label: 'Region', type: 'text', value: 'cn' }],
      interfaces: [{
        id: 'price', label: 'Price', method: 'GET', path: '/v1/{symbol}',
        query: { region: '{region}', period: '{period}' },
        fields: [{ id: 'symbol', label: 'Symbol', type: 'text' }, { id: 'period', label: 'Period', type: 'text' }],
      }],
    }],
    defs: [
      {
        id: 'q1', label: 'Quote', preset: 'quotes', interface: 'price', fields: { symbol: 'AAPL', period: '1d' },
        format: { kind: 'text' }, display: { type: 'text' }, extract: { value: '$.price' },
      },
      { id: 'builtin', label: 'Time', preset: 'system', interface: 'clock', fields: { mode: 'time' } },
    ],
    seeded: true,
  }))

  const report = migrateDataV3(dir)
  assert.deepEqual(report, { migrated: true, requests: 1 })
  const metrics = JSON.parse(readFileSync(join(dir, 'metrics.json'), 'utf8'))
  assert.equal(metrics.version, 3)
  assert.equal(metrics.platforms[0].interfaces, undefined, 'the platform keeps only its connection')
  assert.deepEqual(metrics.platforms[0].params[0], { key: 'region', label: 'Region', type: 'text', value: 'cn' })

  const moved = metrics.defs.find(def => def.id === 'q1')
  assert.equal(moved.interface, undefined)
  assert.equal(moved.fields, undefined)
  assert.deepEqual(moved.request, { method: 'GET', path: '/v1/AAPL', query: { region: 'cn', period: '1d' } })

  const builtin = metrics.defs.find(def => def.id === 'builtin')
  assert.equal(builtin.interface, 'clock', 'built-in readouts keep their interface selector')
  assert.ok(existsSync(join(dir, 'metrics.pre-v3.json')), 'the previous file is backed up')

  const before = readFileSync(join(dir, 'metrics.json'), 'utf8')
  assert.deepEqual(migrateDataV3(dir), { migrated: false, requests: 0 }, 'the second run is a no-op')
  assert.equal(readFileSync(join(dir, 'metrics.json'), 'utf8'), before)
})

test('migration v4 turns platforms into namespaces and definitions into value sources', () => {
  const dir = mkdtempSync(join(tmpdir(), 'info-card-v4-'))
  writeFileSync(join(dir, 'metrics.json'), JSON.stringify({
    version: 3,
    settings: { timeoutMs: 8000, allowHttp: false },
    platforms: [
      {
        id: 'quotes', label: 'Quotes', baseUrl: 'https://api.example.com',
        auth: { type: 'bearer', secretRef: 'IC_QUOTES' },
        headers: { 'x-app': 'ic', 'x-region': '{region}' },
        params: [{ key: 'region', label: 'Region', type: 'text', value: 'cn' }],
      },
      {
        id: 'ark', label: 'Ark', kind: 'adapter', adapter: 'volcengine-ark',
        baseUrl: 'https://open.volcengineapi.com',
        auth: { type: 'secret', secretRef: 'IC_ARK' },
        params: [
          { key: 'region', label: 'Region', type: 'text', value: 'cn-beijing' },
          { key: 'accessKeyId', label: 'AK', type: 'text', value: 'AKLT' },
        ],
      },
      { id: 'system', label: 'System', params: [] },
      { id: 'wttr', label: 'Weather', baseUrl: 'https://wttr.in', params: [] },
    ],
    defs: [
      {
        id: 'q1', label: 'Quote', preset: 'quotes',
        request: { method: 'GET', path: '/v1/price', query: { region: '{region}', period: '1d' } },
        extract: { value: '$.price' }, format: { kind: 'currency' }, display: { type: 'text' },
      },
      {
        id: 'ark-5h', label: '5h', preset: 'ark', interface: 'coding-plan',
        fields: { window: 'session', measure: 'used' },
        format: { kind: 'percent' }, display: { type: 'bar' },
      },
      {
        id: 'sys-clock', label: 'Time', preset: 'system', interface: 'clock',
        fields: { mode: 'time' }, format: { kind: 'text', live: 'time' }, display: { type: 'text' },
      },
      {
        id: 'w1', label: 'Temp', preset: 'wttr', interface: 'current-temp',
        fields: { city: '上海' }, format: { kind: 'text' }, display: { type: 'text' },
      },
      { id: 'gone', label: 'Gone', preset: 'gone', request: { method: 'GET', path: '/x' } },
    ],
    seeded: true,
  }))

  const report = migrateDataV4(dir)
  assert.equal(report.migrated, true)
  assert.equal(report.legacy, 0)
  const metrics = JSON.parse(readFileSync(join(dir, 'metrics.json'), 'utf8'))
  assert.equal(metrics.version, 4)
  assert.ok(existsSync(join(dir, 'metrics.pre-v4.json')))

  const quotes = metrics.platforms.find(platform => platform.id === 'quotes')
  assert.equal(quotes.baseUrl, undefined)
  assert.equal(quotes.auth, undefined)
  assert.equal(quotes.headers, undefined)
  assert.deepEqual(quotes.params.map(param => [param.key, param.type]), [['region', 'text'], ['secret', 'secret']])

  const dropped = metrics.platforms.map(platform => platform.id)
  assert.equal(dropped.includes('system'), false)
  assert.equal(dropped.includes('wttr'), false)
  assert.equal(dropped.includes('ark'), true)

  const quote = metrics.defs.find(def => def.id === 'q1')
  assert.equal(quote.platform, 'quotes')
  assert.equal(quote.value.kind, 'request')
  assert.equal(quote.value.url, 'https://api.example.com/v1/price')
  assert.equal(quote.value.query.region, '{param:region}')
  assert.equal(quote.value.headers.authorization, 'Bearer {param:secret}')
  assert.equal(quote.value.headers['x-region'], '{param:region}')

  const ark = metrics.defs.find(def => def.id === 'ark-5h')
  assert.deepEqual(ark.value, { kind: 'function', fn: 'arkUsage' })
  assert.equal(ark.platform, 'ark')

  const clock = metrics.defs.find(def => def.id === 'sys-clock')
  assert.deepEqual(clock.value, { kind: 'function', fn: 'now' })
  assert.equal(clock.platform, 'system')

  const weatherDef = metrics.defs.find(def => def.id === 'w1')
  assert.equal(weatherDef.platform, 'weather')
  assert.equal(weatherDef.value.fn, 'weather')
  assert.deepEqual(weatherDef.fields, { city: '上海', metric: 'current-temp' })

  const gone = metrics.defs.find(def => def.id === 'gone')
  assert.deepEqual(gone.value, { kind: 'env', name: 'LEGACY_DISABLED' })

  const before = readFileSync(join(dir, 'metrics.json'), 'utf8')
  assert.deepEqual(migrateDataV4(dir), { migrated: false, legacy: 0 })
  assert.equal(readFileSync(join(dir, 'metrics.json'), 'utf8'), before)
})

test('migration v5 turns function values and parameters into expressions', () => {
  const dir = mkdtempSync(join(tmpdir(), 'info-card-v5-'))
  writeFileSync(join(dir, 'metrics.json'), JSON.stringify({
    version: 4,
    platforms: [
      {
        id: 'demo', label: 'Demo',
        params: [
          { key: 'region', label: 'Region', type: 'text', value: 'cn' },
          { key: 'derive', label: 'Derive', type: 'function', fn: 'md5', args: [{ param: 'region' }] },
          { key: 'key', label: 'Key', type: 'secret', ref: 'IC_D' },
        ],
      },
      {
        id: 'ark', label: 'Ark',
        params: [
          { key: 'region', label: 'Region', type: 'text', value: 'cn-beijing' },
          { key: 'accessKeyId', label: 'AK', type: 'text', value: 'AKLT' },
          { key: 'secretAccessKey', label: 'SK', type: 'secret', ref: 'IC_ARK' },
        ],
      },
    ],
    defs: [
      {
        id: 'w', label: 'Weather', platform: 'demo',
        value: { kind: 'function', fn: 'weather' }, fields: { city: '上海', metric: 'humidity' },
        format: { kind: 'text' }, display: { type: 'text' }, extract: { value: '$' },
      },
      { id: 'p', label: 'Region', platform: 'demo', value: { kind: 'param', param: 'region' }, format: { kind: 'text' }, display: { type: 'text' } },
      { id: 'e', label: 'Env', platform: 'demo', value: { kind: 'env', name: 'API_HOST' }, format: { kind: 'text' }, display: { type: 'text' } },
      {
        id: 'r', label: 'Req', platform: 'demo',
        value: { kind: 'request', method: 'GET', url: 'https://api.test/{param:region}' },
        extract: { value: '$.x' }, format: { kind: 'text' }, display: { type: 'text' },
      },
    ],
  }))
  writeFileSync(join(dir, 'layout.json'), JSON.stringify({
    version: 2, revision: 3, zones: {},
    cards: [{ id: 'c1', zone: 'top-right', rows: [{ cells: [{ metric: 'w' }, { metric: 'ark-session' }] }] }],
  }))

  const report = migrateDataV5(dir)
  assert.equal(report.migrated, true)
  const metrics = JSON.parse(readFileSync(join(dir, 'metrics.json'), 'utf8'))
  assert.equal(metrics.version, 5)
  assert.ok(existsSync(join(dir, 'metrics.pre-v5.json')))
  assert.ok(existsSync(join(dir, 'layout.pre-v5.json')))

  const demo = metrics.platforms.find(platform => platform.id === 'demo')
  const derive = demo.params.find(param => param.key === 'derive')
  assert.equal(derive.type, 'expression')
  assert.equal(derive.expression, '$md5($demo.region)')
  assert.equal(derive.fn, undefined)

  const weather = metrics.defs.find(def => def.id === 'w')
  assert.deepEqual(weather.value, { kind: 'expression', expression: '$weather(city: "上海", metric: "humidity")' })
  assert.equal(weather.fields, undefined)
  assert.equal(weather.extract, undefined)
  assert.equal(metrics.defs.find(def => def.id === 'p').value.expression, '$demo.region')
  assert.equal(metrics.defs.find(def => def.id === 'e').value.expression, '$env.API_HOST')
  assert.deepEqual(metrics.defs.find(def => def.id === 'r').value, { kind: 'request', method: 'GET', url: 'https://api.test/{param:region}' })

  const ark = metrics.defs.find(def => def.id === 'ark-session')
  assert.equal(ark.platform, 'ark')
  assert.equal(typeof ark.script, 'string')
  assert.match(ark.script, /ctx\.integration\.ark\.codingPlanUsage/)
  assert.equal(ark.display.type, 'bar')

  const layout = JSON.parse(readFileSync(join(dir, 'layout.json'), 'utf8'))
  assert.deepEqual(layout.cards[0].rows[0].cells, [{ metric: 'w' }, { metric: 'ark-session' }])

  const before = readFileSync(join(dir, 'metrics.json'), 'utf8')
  assert.deepEqual(migrateDataV5(dir), { migrated: false, legacy: 0 })
  assert.equal(readFileSync(join(dir, 'metrics.json'), 'utf8'), before)
})

test('migration v5 does not preinstall Ark metadata without a card reference', () => {
  const dir = mkdtempSync(join(tmpdir(), 'info-card-v5-noark-'))
  writeFileSync(join(dir, 'metrics.json'), JSON.stringify({
    version: 4,
    platforms: [{ id: 'ark', label: 'Ark', params: [] }],
    defs: [],
  }))
  migrateDataV5(dir)
  const metrics = JSON.parse(readFileSync(join(dir, 'metrics.json'), 'utf8'))
  assert.deepEqual(metrics.defs, [])
})

test('migration v6 leaves existing platform data at version 6 untouched', () => {
  const dir = mkdtempSync(join(tmpdir(), 'info-card-v6-existing-'))
  const before = {
    version: 6,
    settings: { timeoutMs: 8000, allowHttp: false },
    platforms: [
      { id: 'ark', label: 'Volcengine Ark', params: [] },
      { id: 'wttr', label: 'Weather', params: [{ key: 'city', label: 'City', type: 'text', value: 'Shanghai' }] },
    ],
    defs: [],
    seeded: true,
    platformSeeded: true,
  }
  writeFileSync(join(dir, 'metrics.json'), JSON.stringify(before, null, 2))
  const report = migrateDataV6(dir)
  assert.equal(report.migrated, false)
  assert.deepEqual(JSON.parse(readFileSync(join(dir, 'metrics.json'), 'utf8')), before)
})
