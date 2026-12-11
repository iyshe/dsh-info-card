import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { MetricsStore } from '../src/host/stores/metrics-store.ts'
import { LayoutStore, defaultZones } from '../src/host/stores/layout-store.ts'
import { Scheduler } from '../src/host/scheduler.ts'
import { createPresets } from '../src/host/presets/index.ts'
import { createHandlers } from '../src/host/channel/handlers.ts'

function harness() {
  const dir = mkdtempSync(join(tmpdir(), 'info-card-handlers-'))
  const store = new MetricsStore(dir)
  const layout = new LayoutStore(dir)
  const scheduler = new Scheduler({ minIntervalMs: 60_000 })
  const presets = createPresets()
  const buildEnv = () => ({
    locale: 'en',
    version: '0.1.0',
    getAccount: () => undefined,
    resolveCredential: async () => undefined,
    accountMetadata: () => ({ version: '0.1.0', locale: 'en', timezoneOffsetSeconds: 0 }),
    fetchPolicy: { timeoutMs: 8000, maxResponseBytes: 262_144, allowHttp: false },
  })
  const handler = createHandlers({
    store, layout, scheduler, presets, buildEnv,
    dataDir: { path: dir, source: 'plugin', reasons: [] },
    endpointCheck: async () => {},
  })
  return { handler, store, layout, scheduler, dir }
}

const linkDef = {
  id: 'volc-link',
  label: '火山',
  preset: 'volcengine',
  interface: 'coding-plan-quota',
  format: { kind: 'link' },
  display: { type: 'link' },
  link: { url: 'https://console.volcengine.com/ark' },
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
  assert.equal(result.value.presets.length, 5)
  assert.equal(result.value.settings.refreshMinIntervalMs, 180_000)
  assert.equal(result.value.dataDir.source, 'plugin')
})

test('define, update, delete and snapshot for a link metric', async () => {
  const { handler } = harness()
  const created = await handler('define', { def: linkDef }, undefined)
  assert.equal(created.ok, true)
  const snapshot = await handler('refresh', { force: true }, undefined)
  assert.equal(snapshot.ok, true)
  const metric = snapshot.value.metrics.find(entry => entry.id === 'volc-link')
  assert.equal(metric.status, 'link')
  assert.equal(metric.link.url, linkDef.link.url)

  const updated = await handler('update', { id: 'volc-link', def: { ...linkDef, label: '火山额度' } }, undefined)
  assert.equal(updated.ok, true)
  assert.equal(updated.value.def.label, '火山额度')

  const removed = await handler('delete', { id: 'volc-link' }, undefined)
  assert.equal(removed.ok, true)
  assert.equal(removed.value.removed, 'volc-link')
})

test('a duplicate id and an incompatible display are refused', async () => {
  const { handler } = harness()
  await handler('define', { def: linkDef }, undefined)
  const duplicate = await handler('define', { def: linkDef }, undefined)
  assert.equal(duplicate.ok, false)
  assert.equal(duplicate.error.code, 'duplicate-id')
  const bad = await handler('define', {
    def: { ...linkDef, id: 'bad-display', format: { kind: 'text' }, display: { type: 'bar' }, extract: { value: '$.v' } },
  }, undefined)
  assert.equal(bad.ok, false)
  assert.equal(bad.error.code, 'incompatible-display')
})

test('settings validate and update the scheduler interval', async () => {
  const { handler, scheduler } = harness()
  const bad = await handler('settings', { settings: { refreshMinIntervalMs: 10 } }, undefined)
  assert.equal(bad.ok, false)
  assert.equal(bad.error.code, 'invalid-settings')
  const good = await handler('settings', { settings: { refreshMinIntervalMs: 60_000 } }, undefined)
  assert.equal(good.ok, true)
  assert.equal(scheduler.minIntervalMs, 60_000)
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
  const result = await handler('test', { def: linkDef }, undefined)
  assert.equal(result.ok, true)
  assert.equal(result.value.status, 'link')
  assert.equal(result.value.values.length, 1)
  assert.equal(Object.prototype.hasOwnProperty.call(result.value, 'raw'), false)
})

test('unknown endpoints and malformed payloads are reported, never thrown', async () => {
  const { handler } = harness()
  const unknown = await handler('nope', {}, undefined)
  assert.equal(unknown.error.code, 'unknown-endpoint')
  const malformed = await handler('define', { def: null }, undefined)
  assert.equal(malformed.error.code, 'bad-request')
})