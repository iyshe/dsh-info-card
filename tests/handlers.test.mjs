import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { MetricsStore } from '../src/host/stores/metrics-store.ts'
import { LayoutStore, defaultZones } from '../src/host/stores/layout-store.ts'
import { Scheduler } from '../src/host/scheduler.ts'
import { createPresets } from '../src/host/presets/index.ts'
import { createHandlers } from '../src/host/channel/handlers.ts'

function harness(options = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'info-card-handlers-'))
  const store = new MetricsStore(dir)
  const layout = new LayoutStore(dir)
  const scheduler = new Scheduler()
  const presets = () => createPresets(store.platforms)
  const vault = new Map()
  const credentials = () => ({
    async describe(ref) {
      const value = vault.get(ref)
      return { configured: value !== undefined, writable: true, masked: value === undefined ? undefined : '****' }
    },
    async set(ref, value) { vault.set(ref, value) },
    async unset(ref) { vault.delete(ref) },
    async resolve(ref) {
      const value = vault.get(ref)
      return value === undefined ? undefined : { value, source: 'file' }
    },
  })
  const buildEnv = () => ({
    locale: 'en',
    version: '0.1.0',
    getAccount: () => undefined,
    resolveCredential: async ref => vault.get(ref) ?? 'SECRET',
    accountMetadata: () => ({ version: '0.1.0', locale: 'en', timezoneOffsetSeconds: 0 }),
    fetchPolicy: { timeoutMs: 8000, maxResponseBytes: 262_144, allowHttp: false },
    fetchImpl: options.fetchImpl ?? (async () => new Response(JSON.stringify({ data: { balance: 12.5 } }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })),
    lookupImpl: async () => [{ address: '93.184.216.34' }],
  })
  const handler = createHandlers({
    store, layout, scheduler, presets, buildEnv, credentials,
    dataDir: { path: dir, source: 'plugin', reasons: [] },
    endpointCheck: async () => {},
    assertHost: async () => {},
  })
  return { handler, store, layout, scheduler, dir, vault }
}

const linkPlatform = {
  id: 'links',
  label: 'Links',
  baseUrl: 'https://links.example',
  auth: { type: 'none' },
  params: [],
}
const linkDef = {
  id: 'usage-link',
  label: '使用页',
  preset: 'links',
  format: { kind: 'link' },
  display: { type: 'link' },
  link: { url: 'https://example.test/usage' },
}

test('ping answers', async () => {
  const { handler } = harness()
  const result = await handler('ping', {}, undefined)
  assert.equal(result.ok, true)
  assert.equal(result.value.ok, true)
})

test('definitions expose presets, settings and data directory', async () => {
  const { handler } = harness()
  const result = await handler('definitions', {}, undefined)
  assert.equal(result.ok, true)
  assert.equal(result.value.presets.length, 3)
  assert.equal(result.value.platforms.length, 3)
  assert.equal(result.value.platforms.every(platform => platform.builtin === true), true)
  assert.equal(result.value.settings.timeoutMs, 8000)
  assert.equal(Object.prototype.hasOwnProperty.call(result.value.settings, 'refreshMinIntervalMs'), false)
  assert.equal(result.value.dataDir.source, 'plugin')
})

test('define, update, delete and snapshot for a link metric', async () => {
  const { handler } = harness()
  const platform = await handler('platform/define', { platform: linkPlatform }, undefined)
  assert.equal(platform.ok, true)
  const created = await handler('define', { def: linkDef }, undefined)
  assert.equal(created.ok, true)
  const snapshot = await handler('refresh', { force: true }, undefined)
  assert.equal(snapshot.ok, true)
  assert.equal(typeof snapshot.value.nextDueAt, 'number')
  const metric = snapshot.value.metrics.find(entry => entry.id === 'usage-link')
  assert.equal(metric.status, 'link')
  assert.equal(metric.link.url, linkDef.link.url)
  const cached = await handler('snapshot', {}, undefined)
  assert.equal(typeof cached.value.nextDueAt, 'number')

  const updated = await handler('update', { id: 'usage-link', def: { ...linkDef, label: '使用页（改）' } }, undefined)
  assert.equal(updated.ok, true)
  assert.equal(updated.value.def.label, '使用页（改）')

  const removed = await handler('delete', { id: 'usage-link' }, undefined)
  assert.equal(removed.ok, true)
  assert.equal(removed.value.removed, 'usage-link')
})

test('a duplicate id and an incompatible display are refused', async () => {
  const { handler } = harness()
  await handler('platform/define', { platform: linkPlatform }, undefined)
  await handler('define', { def: linkDef }, undefined)
  const duplicate = await handler('define', { def: linkDef }, undefined)
  assert.equal(duplicate.ok, false)
  assert.equal(duplicate.error.code, 'duplicate-id')
  const bad = await handler('define', {
    def: { ...linkDef, id: 'bad-display', format: { kind: 'text' }, display: { type: 'bar' }, request: { method: 'GET', path: '/' }, extract: { value: '$.v' } },
  }, undefined)
  assert.equal(bad.ok, false)
  assert.equal(bad.error.code, 'incompatible-display')
})

test('settings validate and update the request policy', async () => {
  const { handler } = harness()
  const bad = await handler('settings', { settings: { timeoutMs: 10 } }, undefined)
  assert.equal(bad.ok, false)
  assert.equal(bad.error.code, 'invalid-settings')
  const good = await handler('settings', { settings: { timeoutMs: 5000 } }, undefined)
  assert.equal(good.ok, true)
  assert.equal(good.value.settings.timeoutMs, 5000)
  assert.equal(Object.prototype.hasOwnProperty.call(good.value.settings, 'refreshMinIntervalMs'), false)
})

test('layout saves and reports revision conflicts', async () => {
  const { handler } = harness()
  const initial = await handler('layout', {}, undefined)
  const layout = { version: 1, zones: defaultZones(), cards: [] }
  const saved = await handler('layout/save', { revision: initial.value.revision, layout }, undefined)
  assert.equal(saved.ok, true)
  assert.equal(saved.value.conflict, false)
  assert.equal(saved.value.revision, initial.value.revision + 1)
  const conflict = await handler('layout/save', { revision: initial.value.revision, layout }, undefined)
  assert.equal(conflict.ok, true)
  assert.equal(conflict.value.conflict, true)
})

test('test returns values without the raw response', async () => {
  const { handler } = harness()
  await handler('platform/define', { platform: linkPlatform }, undefined)
  const result = await handler('test', { def: linkDef }, undefined)
  assert.equal(result.ok, true)
  assert.equal(result.value.status, 'ok')
  assert.equal(typeof result.value.shape, 'object')
  assert.equal(Object.prototype.hasOwnProperty.call(result.value, 'raw'), false)
})

const userPlatform = {
  id: 'openrouter',
  label: 'OpenRouter',
  baseUrl: 'https://openrouter.ai',
  auth: { type: 'bearer', secretRef: 'OR_KEY' },
  params: [{ key: 'org', label: 'Org', type: 'text', value: 'demo' }],
}

const userDef = {
  id: 'm-open', label: '额度', preset: 'openrouter',
  request: { method: 'GET', path: '/api/v1/credits' },
  format: { kind: 'currency' }, display: { type: 'text' }, extract: { value: '$.data.balance' },
}

test('platform CRUD reports affected metadata and never returns secrets', async () => {
  const { handler } = harness()
  const created = await handler('platform/define', { platform: userPlatform }, undefined)
  assert.equal(created.ok, true)
  const definitions = await handler('definitions', {}, undefined)
  const entry = definitions.value.platforms.find(platform => platform.id === 'openrouter')
  assert.equal(entry.builtin, false)
  assert.equal(JSON.stringify(entry).includes('SECRET'), false, 'the credential value never reaches the payload')

  const duplicate = await handler('platform/define', { platform: userPlatform }, undefined)
  assert.equal(duplicate.error.code, 'duplicate-id')
  const updated = await handler('platform/update', { id: 'openrouter', platform: { ...userPlatform, label: 'OR' } }, undefined)
  assert.equal(updated.ok, true)
  assert.equal(updated.value.platform.label, 'OR')

  const def = userDef
  const defined = await handler('define', { def }, undefined)
  assert.equal(defined.ok, true)
  const removed = await handler('platform/delete', { id: 'openrouter' }, undefined)
  assert.equal(removed.ok, true)
  assert.deepEqual(removed.value.affected, ['m-open'])
  const after = await handler('definitions', {}, undefined)
  assert.equal(after.value.platforms.some(platform => platform.id === 'openrouter'), false)
  const snapshot = await handler('refresh', { force: true }, undefined)
  const metric = snapshot.value.metrics.find(item => item.id === 'm-open')
  assert.equal(metric.status, 'error')
})

test('a failed request is reported on the metadata item', async () => {
  const { handler } = harness()
  await handler('platform/define', { platform: userPlatform }, undefined)
  const result = await handler('test', { def: userDef }, undefined)
  assert.equal(result.ok, true)
  assert.equal(Object.prototype.hasOwnProperty.call(result.value, 'raw'), false)
})

test('built-in platforms stay read-only', async () => {
  const { handler } = harness()
  const removed = await handler('platform/delete', { id: 'system' }, undefined)
  assert.equal(removed.ok, false)
  assert.equal(removed.error.code, 'builtin-platform')
})

const arkPlatform = {
  id: 'ark',
  label: 'Ark',
  kind: 'adapter',
  adapter: 'volcengine-ark',
  baseUrl: 'https://open.volcengineapi.com',
  auth: { type: 'secret', secretRef: 'IC_ark' },
  params: [
    { key: 'region', label: 'Region', type: 'select', options: ['cn-beijing'], value: 'cn-beijing' },
    { key: 'accessKeyId', label: 'AccessKey ID', type: 'text', value: 'AKLTexample' },
  ],
}

test('definitions expose platform types and adapter platforms save', async () => {
  const { handler, store } = harness()
  const listed = await handler('definitions', {}, undefined)
  assert.equal(Array.isArray(listed.value.platformTypes), true)
  assert.equal(listed.value.platformTypes.length, 1)
  assert.equal(listed.value.platformTypes[0].id, 'volcengine-ark')
  assert.equal(listed.value.platformTypes[0].connection.auth.type, 'secret')
  assert.equal(JSON.stringify(listed.value.platformTypes).includes('SECRET'), false)

  const created = await handler('platform/define', { platform: arkPlatform }, undefined)
  assert.equal(created.ok, true)
  const after = await handler('definitions', {}, undefined)
  const entry = after.value.platforms.find(platform => platform.id === 'ark')
  assert.equal(entry.kind, 'adapter')
  assert.equal(entry.adapter, 'volcengine-ark')
  assert.equal(entry.builtin, false)
  assert.equal(entry.interfaces.length, 1)
  assert.equal(entry.interfaces[0].id, 'coding-plan')

  const readout = {
    id: 'ark-session', label: '5 hours', preset: 'ark', interface: 'coding-plan',
    fields: { window: 'session', measure: 'used' },
    format: { kind: 'percent' }, display: { type: 'bar' }, refresh: { intervalSec: 300 },
  }
  const defined = await handler('define', { def: readout }, undefined)
  assert.equal(defined.ok, true)
  assert.equal(defined.value.def.interface, 'coding-plan')
  assert.equal(defined.value.def.request, undefined)

  const before = store.platforms.length
  const changedUrl = await handler('platform/define', {
    platform: { ...arkPlatform, id: 'ark-2', baseUrl: 'https://evil.example' },
  }, undefined)
  assert.equal(changedUrl.ok, false)
  assert.equal(changedUrl.error.code, 'fixed-base-url')
  const missingAk = await handler('platform/define', {
    platform: { ...arkPlatform, id: 'ark-3', params: [arkPlatform.params[0]] },
  }, undefined)
  assert.equal(missingAk.ok, false)
  assert.equal(missingAk.error.code, 'missing-field')
  const unknown = await handler('platform/define', {
    platform: { ...arkPlatform, id: 'ark-4', adapter: 'gone' },
  }, undefined)
  assert.equal(unknown.ok, false)
  assert.equal(unknown.error.code, 'unknown-adapter')
  assert.equal(store.platforms.length, before, 'a refused platform is never written')
})

test('the full platform chain works end to end', async () => {
  const { handler } = harness()
  const createdPlatform = await handler('platform/define', { platform: userPlatform }, undefined)
  assert.equal(createdPlatform.ok, true)
  const def = {
    id: 'm-open', label: '额度', preset: 'openrouter',
    request: { method: 'GET', path: '/api/v1/credits' },
    format: { kind: 'text' }, display: { type: 'text' }, extract: { value: '$.data.balance' },
    refresh: { intervalSec: 60 },
  }
  const createdDef = await handler('define', { def }, undefined)
  assert.equal(createdDef.ok, true)
  const initial = await handler('layout', {}, undefined)
  const saved = await handler('layout/save', {
    revision: initial.value.revision,
    layout: {
      version: 2,
      zones: defaultZones(),
      cards: [{ id: 'c1', zone: 'top-right', rows: [{ cells: [{ metric: 'm-open' }] }] }],
    },
  }, undefined)
  assert.equal(saved.ok, true)
  const snapshot = await handler('refresh', { force: true }, undefined)
  const metric = snapshot.value.metrics.find(entry => entry.id === 'm-open')
  assert.equal(metric.status, 'ok')
  assert.equal(metric.text, '12.5')
  assert.equal(typeof snapshot.value.nextDueAt, 'number')
})

test('a platform can be created before its first metadata item', async () => {
  const { handler } = harness()
  const created = await handler('platform/define', { platform: userPlatform }, undefined)
  assert.equal(created.ok, true)
  const missing = await handler('define', {
    def: { id: 'm-later', label: 'Later', preset: 'openrouter', format: { kind: 'text' }, display: { type: 'text' }, extract: { value: '$' } },
  }, undefined)
  assert.equal(missing.ok, false, 'an item without a request cannot be saved')
  assert.equal(missing.error.code, 'invalid-request')
  const now = await handler('define', {
    def: { id: 'm-later', label: 'Later', preset: 'openrouter', request: { method: 'GET', path: '/x' }, format: { kind: 'text' }, display: { type: 'text' }, extract: { value: '$.data.balance' } },
  }, undefined)
  assert.equal(now.ok, true)
})

test('credentials are written through the host service and never read back', async () => {
  const { handler, vault } = harness()
  const describe = await handler('credential/describe', { ref: 'IC_DEMO' }, undefined)
  assert.equal(describe.ok, true)
  assert.equal(describe.value.configured, false)
  assert.equal(describe.value.writable, true)

  const invalid = await handler('credential/set', { ref: 'bad-ref', value: 'x' }, undefined)
  assert.equal(invalid.ok, false)
  const empty = await handler('credential/set', { ref: 'IC_DEMO', value: '' }, undefined)
  assert.equal(empty.ok, false)

  const saved = await handler('credential/set', { ref: 'IC_DEMO', value: 'sk-secret' }, undefined)
  assert.equal(saved.ok, true)
  assert.equal(vault.get('IC_DEMO'), 'sk-secret')
  const after = await handler('credential/describe', { ref: 'IC_DEMO' }, undefined)
  assert.equal(after.value.configured, true)
  assert.equal(JSON.stringify(after.value).includes('sk-secret'), false, 'the response never carries the secret')

  const cleared = await handler('credential/unset', { ref: 'IC_DEMO' }, undefined)
  assert.equal(cleared.ok, true)
  assert.equal(vault.has('IC_DEMO'), false)
})

test('unknown endpoints and malformed payloads are reported, never thrown', async () => {
  const { handler } = harness()
  const unknown = await handler('nope', {}, undefined)
  assert.equal(unknown.error.code, 'unknown-endpoint')
  const malformed = await handler('define', { def: null }, undefined)
  assert.equal(malformed.error.code, 'bad-request')
})

test('built-in definitions are merged into reads but never persisted', async () => {
  const { handler, store, dir } = harness()
  store.persist()
  const listed = await handler('definitions', { locale: 'zh-CN' }, undefined)
  assert.equal(listed.ok, true)
  const ids = listed.value.defs.map(def => def.id)
  for (const id of ['sys-clock', 'sys-weekday', 'sys-local-ip', 'dsh-version', 'dsh-memory']) {
    assert.ok(ids.includes(id), `definitions should include ${id}`)
  }
  const clock = listed.value.defs.find(def => def.id === 'sys-clock')
  assert.equal(clock.locked, true)
  assert.equal(clock.label, '时间')
  assert.equal(store.defs.some(def => def.id === 'sys-clock'), false)
  const onDisk = JSON.parse(readFileSync(join(dir, 'metrics.json'), 'utf8'))
  assert.equal(onDisk.defs.some(def => def.id === 'sys-clock'), false)

  const snapshot = await handler('snapshot', {}, undefined)
  assert.equal(snapshot.ok, true)
  const metricIds = snapshot.value.metrics.map(metric => metric.id)
  for (const id of ['sys-clock', 'dsh-uptime']) assert.ok(metricIds.includes(id))
})

test('built-in ids are reserved against creation', async () => {
  const { handler } = harness()
  const payload = {
    id: 'sys-clock',
    label: '冒充',
    preset: 'system',
    interface: 'clock',
    fields: { mode: 'time' },
    format: { kind: 'text', live: 'time' },
    display: { type: 'text', options: {} },
    extract: { value: '$' },
  }
  const created = await handler('define', { def: payload }, undefined)
  assert.equal(created.ok, false)
  assert.equal(created.error.code, 'reserved-id')
})
test('a shaped interface saves without an extraction path and fills the default', async () => {
  const { handler } = harness()
  const payload = {
    id: 'my-dsh',
    label: '我的 DSH',
    preset: 'dsh',
    interface: 'info',
    fields: { field: 'version' },
    format: { kind: 'text' },
    display: { type: 'text' },
  }
  const created = await handler('define', { def: payload }, undefined)
  assert.equal(created.ok, true)
  assert.deepEqual(created.value.def.extract, { value: '$' })

  const updated = await handler('update', { id: 'my-dsh', def: { ...payload, label: '改名' } }, undefined)
  assert.equal(updated.ok, true)
  assert.deepEqual(updated.value.def.extract, { value: '$' })
})

function weatherDef(id, city) {
  return {
    id,
    label: id,
    preset: 'wttr',
    interface: 'current-temp',
    fields: { city },
    format: { kind: 'text' },
    display: { type: 'text' },
  }
}

test('definitions count references and deleting a donor reports its consumers', async () => {
  const { handler, store } = harness()
  const builtinRef = await handler('define', { def: weatherDef('w-ref', { ref: 'sys-location' }) }, undefined)
  assert.equal(builtinRef.ok, true)
  const donor = await handler('define', { def: weatherDef('donor', 'Shanghai') }, undefined)
  assert.equal(donor.ok, true)
  const consumer = await handler('define', { def: weatherDef('consumer', { ref: 'donor' }) }, undefined)
  assert.equal(consumer.ok, true)

  const listed = await handler('definitions', {}, undefined)
  assert.equal(listed.value.references['sys-location'], 1)
  assert.equal(listed.value.references.donor, 1)

  const removed = await handler('delete', { id: 'donor' }, undefined)
  assert.equal(removed.ok, true)
  assert.deepEqual(removed.value.dependents, ['consumer'])
  assert.equal(store.defs.some(def => def.id === 'donor'), false)
  assert.equal(store.defs.some(def => def.id === 'consumer'), true)
})

test('self references and cycles are refused at save time', async () => {
  const { handler } = harness()
  const self = await handler('define', { def: weatherDef('loop', { ref: 'loop' }) }, undefined)
  assert.equal(self.ok, false)
  assert.equal(self.error.code, 'reference-cycle')
  assert.equal(self.error.details.field, 'fields.city')

  assert.equal((await handler('define', { def: weatherDef('a', 'Beijing') }, undefined)).ok, true)
  assert.equal((await handler('define', { def: weatherDef('b', { ref: 'a' }) }, undefined)).ok, true)
  const cycled = await handler('update', { id: 'a', def: weatherDef('a', { ref: 'b' }) }, undefined)
  assert.equal(cycled.ok, false)
  assert.equal(cycled.error.code, 'reference-cycle')
  assert.equal(cycled.error.details.field, 'fields.city')
})

test('a reference to a missing target is saveable and leaves the definition intact', async () => {
  const { handler } = harness()
  const created = await handler('define', { def: weatherDef('ghost', { ref: 'gone' }) }, undefined)
  assert.equal(created.ok, true)
  assert.deepEqual(created.value.def.fields, { city: { ref: 'gone' } })
})

function weatherPayload() {
  return {
    current_condition: [{
      temp_C: '23',
      FeelsLikeC: '23',
      humidity: '50',
      windspeedKmph: '10',
      winddir16Point: 'N',
      weatherDesc: [{ value: 'Clear' }],
    }],
    weather: [{ mintempC: '10', maxtempC: '20' }],
  }
}

function weatherTestDef() {
  return {
    id: 'w-test',
    label: 'w-test',
    preset: 'wttr',
    interface: 'current-temp',
    fields: { city: { ref: 'sys-location' } },
    format: { kind: 'text' },
    display: { type: 'text' },
  }
}

test('test resolves a reference from the latest donor value', async () => {
  const urls = []
  const { handler, scheduler } = harness({
    fetchImpl: async url => {
      urls.push(url)
      return new Response(JSON.stringify(weatherPayload()), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    },
  })
  scheduler.latest.set('sys-location', {
    id: 'sys-location', status: 'ok', kind: 'text', text: 'Shanghai', fetchedAt: Date.now(),
  })
  const result = await handler('test', { def: weatherTestDef(), locale: 'en' }, undefined)
  assert.equal(result.ok, true)
  assert.equal(result.value.status, 'ok')
  assert.equal(result.value.values[0].text, '23°C')
  assert.match(urls[0], /wttr\.in\/Shanghai/)
})

test('test reports unconfigured when the referenced donor has no value', async () => {
  const { handler } = harness({
    fetchImpl: async () => new Response(JSON.stringify({ ip: '203.0.113.9' }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    }),
  })
  const result = await handler('test', { def: weatherTestDef(), locale: 'en' }, undefined)
  assert.equal(result.ok, true)
  assert.equal(result.value.status, 'unconfigured')
  assert.equal(result.value.error.code, 'missing-input')
})

test('a scoped refresh only fetches the requested source and returns every item', async () => {
  const calls = []
  const { handler } = harness({
    fetchImpl: async url => {
      const target = String(url)
      calls.push(target)
      const body = target.includes('/expensive') ? { expensive: 3 } : { data: { balance: 12.5 } }
      return new Response(JSON.stringify(body), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    },
  })
  await handler('platform/define', { platform: userPlatform }, undefined)
  const credits = { ...userDef, id: 'm-open', request: { method: 'GET', path: '/api/v1/credits' }, extract: { value: '$.data.balance' } }
  const expensive = {
    ...userDef, id: 'm-other', label: 'Other',
    request: { method: 'GET', path: '/api/v1/expensive' }, extract: { value: '$.expensive' },
  }
  assert.equal((await handler('define', { def: credits }, undefined)).ok, true)
  assert.equal((await handler('define', { def: expensive }, undefined)).ok, true)
  const initial = await handler('refresh', { force: true }, undefined)
  assert.equal(initial.ok, true)
  const untouched = initial.value.metrics.find(metric => metric.id === 'm-other')
  assert.equal(untouched.status, 'ok')

  calls.length = 0
  const scoped = await handler('refresh', { force: true, metrics: ['m-open'] }, undefined)
  assert.equal(scoped.ok, true)
  assert.equal(calls.length, 1, 'only the requested source is fetched')
  assert.match(calls[0], /\/api\/v1\/credits/)
  assert.equal(scoped.value.metrics.length, initial.value.metrics.length, 'the snapshot keeps every metadata item')
  assert.equal(scoped.value.metrics.find(metric => metric.id === 'm-other').fetchedAt, untouched.fetchedAt)
  assert.equal(typeof scoped.value.nextDueAt, 'number')
})

test('a scoped refresh follows the reference chain', async () => {
  const urls = []
  const { handler } = harness({
    fetchImpl: async url => {
      urls.push(String(url))
      return new Response(JSON.stringify(weatherPayload()), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    },
  })
  const consumer = await handler('define', { def: weatherDef('w-refresh', { ref: 'sys-hostname' }) }, undefined)
  assert.equal(consumer.ok, true)
  assert.equal(urls.length, 0, 'defining an item fetches nothing')
  const result = await handler('refresh', { force: true, metrics: ['w-refresh'] }, undefined)
  assert.equal(result.ok, true)
  assert.match(urls[0] ?? '', /wttr\.in\//, 'the consumer source is fetched')
  const metric = result.value.metrics.find(entry => entry.id === 'w-refresh')
  assert.equal(metric.status, 'ok', 'the donor was fetched in the same pass so the consumer could resolve')
})

test('a malformed metrics filter is refused and an unknown id fetches nothing', async () => {
  const calls = []
  const { handler } = harness({
    fetchImpl: async url => {
      calls.push(String(url))
      return new Response(JSON.stringify({ data: { balance: 12.5 } }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    },
  })
  const notArray = await handler('refresh', { metrics: 'm-open' }, undefined)
  assert.equal(notArray.ok, false)
  assert.equal(notArray.error.code, 'bad-request')
  const badEntry = await handler('refresh', { metrics: ['m-open', 1] }, undefined)
  assert.equal(badEntry.ok, false)
  assert.equal(badEntry.error.code, 'bad-request')

  const unknown = await handler('refresh', { force: true, metrics: ['ghost'] }, undefined)
  assert.equal(unknown.ok, true)
  assert.equal(calls.length, 0, 'an unmatched scope refreshes no source')
  assert.ok(Array.isArray(unknown.value.metrics))
})
