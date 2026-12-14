/** Host contract tests for the wttr weather platform, text JSON and the v6 migration. */
import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { catalogDefs, isReservedId } from '../src/host/catalog.ts'
import { BUILTIN_PLATFORMS, createPresets, presetCatalog, functionCatalog } from '../src/host/presets/index.ts'
import { seedDefs, seedPlatforms, seedWeatherDefs, seedWttrPlatform } from '../src/host/seeds.ts'
import { MetricsStore } from '../src/host/stores/metrics-store.ts'
import { LayoutStore } from '../src/host/stores/layout-store.ts'
import { Scheduler } from '../src/host/scheduler.ts'
import { createHandlers } from '../src/host/channel/handlers.ts'
import { validateDef, validatePlatform } from '../src/host/core/validate.ts'
import { requestKey } from '../src/host/core/request.ts'
import { migrateDataV6 } from '../src/host/core/migrate.ts'
import { functionSpec } from '../src/host/core/functions.ts'
import { seedCard } from '../src/host/seeds.ts'

const WTTR_PAYLOAD = {
  current_condition: [{
    temp_C: '9',
    FeelsLikeC: '7',
    humidity: '81',
    windspeedKmph: '18',
    winddir16Point: 'NW',
    weatherDesc: [{ value: 'Partly cloudy' }],
  }],
  weather: [
    { maxtempC: '15', mintempC: '9' },
    { maxtempC: '16', mintempC: '10' },
    { maxtempC: '14', mintempC: '8' },
  ],
}

/** @returns {{dir: string, store: MetricsStore}} */
function makeStore(seed = true) {
  const dir = mkdtempSync(join(tmpdir(), 'ic-wttr-'))
  const store = new MetricsStore(dir)
  if (seed) {
    store.seed(seedDefs())
    store.seedPlatforms(seedPlatforms())
  }
  return { dir, store }
}

function catalogOf(store) {
  return presetCatalog(createPresets(store.platforms), 'en')
}

function textResponse(payload, contentType = 'text/plain') {
  return {
    status: 200,
    ok: true,
    headers: new Headers({ 'content-type': contentType }),
    body: null,
    text: async () => JSON.stringify(payload),
  }
}

function readEnv(fetchImpl) {
  return {
    fetchPolicy: { timeoutMs: 1000, maxResponseBytes: 1_000_000, allowHttp: false },
    fetchImpl,
    lookupImpl: async () => [{ address: '93.184.216.34' }],
    processEnv: {},
    paramCache: new Map(),
    fnCache: new Map(),
    exprCache: new Map(),
  }
}

function wttrRuntime(store) {
  return createPresets(store.platforms).find(runtime => runtime.id === 'wttr')
}

test('the built-in catalog has 20 entries and no weather ids', () => {
  const catalog = catalogDefs('en')
  assert.equal(catalog.length, 20)
  assert.equal(catalog.filter(def => def.id.startsWith('weather-')).length, 0)
  assert.deepEqual(BUILTIN_PLATFORMS.map(platform => platform.id), ['system', 'dsh'])
})

test('weather- is not reserved while sys- and dsh- are', () => {
  assert.equal(isReservedId('sys-clock'), true)
  assert.equal(isReservedId('dsh-version'), true)
  assert.equal(isReservedId('weather-custom'), false)
  assert.equal(isReservedId('ark-session'), false)
})

test('a fresh store seeds the wttr platform and seven weather items at version 6', () => {
  const { dir, store } = makeStore()
  const state = JSON.parse(readFileSync(join(dir, 'metrics.json'), 'utf8'))
  assert.equal(state.version, 6)
  assert.deepEqual(state.platforms.map(platform => platform.id), ['ark', 'wttr'])
  const seeded = state.defs.filter(def => def.id.startsWith('weather-'))
  assert.equal(seeded.length, 7)
  for (const def of seeded) {
    assert.equal(def.platform, 'wttr')
    assert.equal(def.value.kind, 'request')
    assert.equal(def.value.acceptTextJson, true)
    assert.equal(def.value.url, 'https://wttr.in/{param:city}?format=j1')
    assert.ok(def.extract.value.startsWith('$.'))
    assert.equal(def.refresh.intervalSec, 300)
  }
  assert.equal(wttrRuntime(store).params[0].key, 'city')
})

test('the seven seeded definitions pass save-time validation', () => {
  const { store } = makeStore()
  const platforms = catalogOf(store)
  for (const def of seedWeatherDefs()) {
    const checked = validateDef(def, { platforms, existing: [], isCreate: true, allowHttp: false })
    assert.equal(checked.ok, true, `${def.id}: ${checked.ok === false ? checked.error.message : ''}`)
  }
})

test('acceptTextJson must be a boolean and changes the request fingerprint', () => {
  const { store } = makeStore()
  const platforms = catalogOf(store)
  const base = seedWeatherDefs()[0]
  const invalid = { ...base, id: 'weather-custom', value: { ...base.value, acceptTextJson: 'yes' } }
  const checked = validateDef(invalid, { platforms, existing: [], isCreate: true, allowHttp: false })
  assert.equal(checked.ok, false)
  assert.equal(checked.error.code, 'invalid-request')

  const plain = { ...base, value: { ...base.value, acceptTextJson: false } }
  assert.notEqual(requestKey(base, {}), requestKey(plain, {}))
})

test('a template with {limit} needs a limit path and unknown slots are rejected', () => {
  const { store } = makeStore()
  const platforms = catalogOf(store)
  const base = seedWeatherDefs()[0]
  const noLimit = { ...base, id: 'weather-custom', format: { kind: 'text', template: '{limit}–{value}°C' } }
  const missing = validateDef(noLimit, { platforms, existing: [], isCreate: true, allowHttp: false })
  assert.equal(missing.ok, false)
  assert.equal(missing.error.code, 'invalid-extract')

  const unknownSlot = { ...base, id: 'weather-custom', format: { kind: 'text', template: '{value} {extra}' } }
  const unknown = validateDef(unknownSlot, { platforms, existing: [], isCreate: true, allowHttp: false })
  assert.equal(unknown.ok, false)
  assert.equal(unknown.error.code, 'invalid-format')

  const nonText = { ...base, id: 'weather-custom', format: { kind: 'count', template: '{value}' }, extract: { value: '$.current_condition[0].temp_C' } }
  const wrongKind = validateDef(nonText, { platforms, existing: [], isCreate: true, allowHttp: false })
  assert.equal(wrongKind.ok, false)
  assert.equal(wrongKind.error.code, 'invalid-format')
})

test('weather-custom is accepted and sys-clock is still refused', () => {
  const { store } = makeStore()
  const platforms = catalogOf(store)
  const base = seedWeatherDefs()[0]
  const custom = validateDef({ ...base, id: 'weather-custom' }, { platforms, existing: [], isCreate: true, allowHttp: false })
  assert.equal(custom.ok, true)
  const reserved = validateDef({ ...base, id: 'sys-clock' }, { platforms, existing: [], isCreate: true, allowHttp: false })
  assert.equal(reserved.ok, false)
  assert.equal(reserved.error.code, 'reserved-id')
})

test('identical requests share one guarded fetch and each item extracts its own field', async () => {
  const { store } = makeStore()
  const defs = seedWeatherDefs()
  const runtime = wttrRuntime(store)
  assert.equal(runtime.sourceKey(defs[0]), runtime.sourceKey(defs[2]))

  let calls = 0
  const env = readEnv(async () => {
    calls += 1
    return textResponse(WTTR_PAYLOAD)
  })
  const metrics = await runtime.read([defs[0], defs[2], defs[1]], env)
  assert.equal(calls, 1)
  assert.equal(metrics.get('weather-current-temp').text, '9°C')
  assert.equal(metrics.get('weather-humidity').text, '81%')
  assert.equal(metrics.get('weather-feels-like').text, '7°C')
})

test('the wind and range presets render composite text', async () => {
  const { store } = makeStore()
  const defs = seedWeatherDefs()
  const runtime = wttrRuntime(store)
  let calls = 0
  const env = readEnv(async () => {
    calls += 1
    return textResponse(WTTR_PAYLOAD)
  })
  const metrics = await runtime.read([defs[3], defs[5], defs[6]], env)
  assert.equal(calls, 1)
  assert.equal(metrics.get('weather-wind').text, '18 km/h NW')
  assert.equal(metrics.get('weather-today-range').text, '9–15°C')
  assert.equal(metrics.get('weather-tomorrow-range').text, '10–16°C')
})

test('a text/plain body is refused unless the request declares acceptTextJson', async () => {
  const { store } = makeStore()
  const def = seedWeatherDefs()[0]
  const plain = { ...def, value: { ...def.value, acceptTextJson: false } }
  const runtime = wttrRuntime(store)
  const env = readEnv(async () => textResponse(WTTR_PAYLOAD))
  const metrics = await runtime.read([plain], env)
  const metric = metrics.get(plain.id)
  assert.equal(metric.status, 'error')
  assert.equal(metric.error.code, 'not-json')
})

test('a missing template field fails instead of rendering an empty string', async () => {
  const { store } = makeStore()
  const def = seedWeatherDefs()[0]
  const broken = { ...def, extract: { value: '$.current_condition[0].temp_C', limit: '$.missing' }, format: { kind: 'text', template: '{value}–{limit}°C' } }
  const runtime = wttrRuntime(store)
  const env = readEnv(async () => textResponse(WTTR_PAYLOAD))
  const metrics = await runtime.read([broken], env)
  const metric = metrics.get(broken.id)
  assert.equal(metric.status, 'error')
  assert.equal(metric.error.code, 'invalid-path')
})

test('the deprecated weather function is hidden from the catalog but still valid', () => {
  const functions = functionCatalog('en')
  assert.equal(functions.some(spec => spec.id === 'weather'), false)
  assert.equal(functionSpec('weather') !== undefined, true)

  const { store } = makeStore()
  const platforms = catalogOf(store)
  const def = {
    id: 'legacy-weather',
    label: 'Legacy weather',
    platform: 'wttr',
    value: { kind: 'expression', expression: '$weather(city: "上海", metric: "humidity")' },
    format: { kind: 'text' },
    display: { type: 'text', options: {} },
  }
  const checked = validateDef(def, { platforms, existing: [], isCreate: true, allowHttp: false })
  assert.equal(checked.ok, true)
})

test('the wttr seeded platform is editable through validatePlatform', () => {
  const { store } = makeStore()
  const platforms = catalogOf(store)
  const wttr = platforms.find(platform => platform.id === 'wttr')
  assert.equal(wttr.builtin, false)
  assert.deepEqual(wttr.params.map(param => param.key), ['city'])
  const updated = validatePlatform(
    { id: 'wttr', label: 'wttr', params: [{ key: 'city', label: '城市', type: 'text', value: '上海' }] },
    { existing: store.platforms.filter(platform => platform.id !== 'wttr'), builtin: ['system', 'dsh'], platforms, allowHttp: false },
  )
  assert.equal(updated.ok, true)
  store.updatePlatform('wttr', { id: 'wttr', label: 'wttr', params: [{ key: 'city', label: '城市', type: 'text', value: '上海' }] })
  assert.equal(store.platforms.find(platform => platform.id === 'wttr').params[0].value, '上海')
})

test('the definitions channel exposes the editable wttr platform and its preset items', async () => {
  const { dir, store } = makeStore()
  const layout = new LayoutStore(dir)
  layout.seed(seedCard())
  const scheduler = new Scheduler()
  const handle = createHandlers({
    store,
    layout,
    scheduler,
    presets: () => createPresets(store.platforms),
    buildEnv: locale => ({
      locale,
      version: '0.1.0',
      getAccount: () => undefined,
      getPlatformSession: () => undefined,
      resolveCredential: async () => undefined,
      accountMetadata: () => ({ version: '0.1.0', locale, timezoneOffsetSeconds: 0 }),
      fetchPolicy: { timeoutMs: 1000, maxResponseBytes: 262_144, allowHttp: false },
    }),
    dataDir: { path: dir, source: 'test', reasons: [] },
    credentials: () => undefined,
  })

  const definitions = await handle('definitions', { locale: 'en' })
  assert.equal(definitions.ok, true)
  const wttr = definitions.value.platforms.find(platform => platform.id === 'wttr')
  assert.ok(wttr)
  assert.equal(wttr.builtin, false)
  assert.deepEqual(wttr.params.map(param => param.key), ['city'])
  assert.equal(definitions.value.defs.filter(def => def.id.startsWith('weather-')).length, 7)
  assert.equal(definitions.value.functions.some(spec => spec.id === 'weather'), false)

  const update = await handle('platform/update', {
    locale: 'en',
    id: 'wttr',
    platform: { id: 'wttr', label: 'wttr', params: [{ key: 'city', label: '城市', type: 'text', value: '上海' }] },
  })
  assert.equal(update.ok, true)
  const remove = await handle('delete', { locale: 'en', id: 'weather-humidity' })
  assert.equal(remove.ok, true)

  const after = await handle('definitions', { locale: 'en' })
  assert.equal(after.value.defs.some(def => def.id === 'weather-humidity'), false)
  assert.equal(after.value.platforms.find(platform => platform.id === 'wttr').params[0].value, '上海')
})

test('the v6 migration backs up, seeds, remaps and is idempotent', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ic-v6-migrate-'))
  const legacyDef = {
    id: 'mmqsueh',
    label: '当前温度',
    platform: 'weather',
    value: { kind: 'expression', expression: '$weather(city: "auto", metric: "current-temp")' },
    format: { kind: 'text' },
    display: { type: 'text', options: {} },
  }
  const v5 = {
    version: 5,
    settings: { timeoutMs: 8000, maxResponseBytes: 262144, allowHttp: false },
    platforms: [{ id: 'weather', label: 'Weather', params: [] }, { id: 'ark', label: '火山方舟', params: [] }],
    defs: [legacyDef, { id: 'ds-balance', label: 'DeepSeek 余额', platform: 'dsh', value: { kind: 'expression', expression: '$dshBalance()' }, format: { kind: 'currency' }, display: { type: 'text', options: {} } }],
    secretRefs: [],
    seeded: true,
    platformSeeded: true,
  }
  writeFileSync(join(dir, 'metrics.json'), JSON.stringify(v5, null, 2))
  writeFileSync(join(dir, 'layout.json'), JSON.stringify({ version: 2, revision: 3, zones: {}, cards: [] }))

  const first = migrateDataV6(dir)
  assert.equal(first.migrated, true)
  assert.equal(existsSync(join(dir, 'metrics.pre-v6.json')), true)
  assert.equal(existsSync(join(dir, 'layout.pre-v6.json')), true)
  const migrated = JSON.parse(readFileSync(join(dir, 'metrics.json'), 'utf8'))
  assert.equal(migrated.version, 6)
  assert.equal(migrated.platforms.some(platform => platform.id === 'weather'), false)
  assert.equal(migrated.platforms.some(platform => platform.id === 'wttr'), true)
  const remapped = migrated.defs.find(def => def.id === 'mmqsueh')
  assert.equal(remapped.platform, 'wttr')
  assert.equal(remapped.value.expression, '$weather(city: "auto", metric: "current-temp")')
  assert.equal(migrated.defs.filter(def => def.id.startsWith('weather-')).length, 7)
  assert.equal(migrated.defs.length, 2 + 7)

  const hash = createHash('sha256').update(readFileSync(join(dir, 'metrics.json'))).digest('hex')
  const second = migrateDataV6(dir)
  assert.equal(second.migrated, false)
  assert.equal(createHash('sha256').update(readFileSync(join(dir, 'metrics.json'))).digest('hex'), hash)

  // A deleted preset does not come back on the next start.
  const pruned = migrated.defs.filter(def => def.id !== 'weather-humidity')
  writeFileSync(join(dir, 'metrics.json'), JSON.stringify({ ...migrated, defs: pruned }, null, 2))
  migrateDataV6(dir)
  const afterDelete = JSON.parse(readFileSync(join(dir, 'metrics.json'), 'utf8'))
  assert.equal(afterDelete.defs.some(def => def.id === 'weather-humidity'), false)

  rmSync(dir, { recursive: true, force: true })
})

test('the v6 migration never overwrites an existing weather id', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ic-v6-keep-'))
  const existing = {
    id: 'weather-current-temp',
    label: '我的温度',
    platform: 'wttr',
    value: { kind: 'expression', expression: '$weather(city: "auto", metric: "current-temp")' },
    format: { kind: 'text' },
    display: { type: 'text', options: {} },
  }
  const v5 = {
    version: 5,
    settings: {},
    platforms: [{ id: 'wttr', label: 'wttr', params: [] }],
    defs: [existing],
    secretRefs: [],
    seeded: true,
    platformSeeded: true,
  }
  writeFileSync(join(dir, 'metrics.json'), JSON.stringify(v5, null, 2))
  migrateDataV6(dir)
  const migrated = JSON.parse(readFileSync(join(dir, 'metrics.json'), 'utf8'))
  assert.equal(migrated.defs.find(def => def.id === 'weather-current-temp').label, '我的温度')
  assert.equal(migrated.defs.filter(def => def.id.startsWith('weather-')).length, 7)
  assert.equal(migrated.platforms.find(platform => platform.id === 'wttr').params.some(param => param.key === 'city'), true)
  rmSync(dir, { recursive: true, force: true })
})
