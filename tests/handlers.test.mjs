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
import { seedPlatforms } from '../src/host/seeds.ts'

function harness(options = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'info-card-handlers-'))
  const store = new MetricsStore(dir)
  store.seedPlatforms(seedPlatforms())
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
    getPlatformSession: () => undefined,
    resolveCredential: async ref => vault.get(ref),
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
  })
  return { handler, store, layout, scheduler, dir, vault }
}

const demoPlatform = {
  id: 'demo',
  label: 'Demo',
  params: [
    { key: 'region', label: 'Region', type: 'text', value: 'cn' },
    { key: 'apiKey', label: 'Key', type: 'secret', ref: 'IC_DEMO' },
  ],
}
const linkDef = {
  id: 'usage-link',
  label: '使用页',
  platform: 'demo',
  format: { kind: 'link' },
  display: { type: 'link' },
  link: { url: 'https://example.test/usage' },
}

test('ping answers', async () => {
  const { handler } = harness()
  const result = await handler('ping', {}, undefined)
  assert.equal(result.ok, true)
})

test('definitions expose platforms, functions and signers', async () => {
  const { handler } = harness()
  const result = await handler('definitions', {}, undefined)
  assert.equal(result.ok, true)
  assert.ok(result.value.platforms.some(platform => platform.id === 'system' && platform.builtin === true))
  assert.ok(result.value.platforms.some(platform => platform.id === 'ark'))
  assert.ok(Array.isArray(result.value.functions) && result.value.functions.length > 0)
  assert.ok(Array.isArray(result.value.signers) && result.value.signers.length > 0)
  assert.equal(result.value.platformTypes, undefined)
  assert.equal(result.value.settings.timeoutMs, 8000)
  assert.equal(result.value.dataDir.source, 'plugin')
})

test('platform CRUD reports affected metadata and never returns secrets', async () => {
  const { handler, store } = harness()
  const created = await handler('platform/define', { platform: demoPlatform }, undefined)
  assert.equal(created.ok, true)
  assert.equal(created.value.platform.params.length, 2)

  await handler('define', { def: linkDef }, undefined)
  await handler('credential/set', { ref: 'IC_DEMO', value: 's3cret' }, undefined)
  const preview = await handler('platform/preview', { platform: demoPlatform }, undefined)
  assert.equal(preview.ok, true)
  assert.equal(preview.value.values.find(entry => entry.key === 'region').value, 'cn')
  assert.equal(preview.value.values.find(entry => entry.key === 'apiKey').value, undefined)
  assert.equal(preview.value.values.find(entry => entry.key === 'apiKey').configured, true)

  const updated = await handler('platform/update', {
    id: 'demo',
    platform: { ...demoPlatform, label: 'Demo 2' },
  }, undefined)
  assert.equal(updated.ok, true)
  assert.equal(updated.value.platform.label, 'Demo 2')

  const removed = await handler('platform/delete', { id: 'demo' }, undefined)
  assert.equal(removed.ok, true)
  assert.deepEqual(removed.value.affected, ['usage-link'])
  assert.equal(store.platforms.some(platform => platform.id === 'demo'), false)
})

test('define, update, delete and snapshot for a link metric', async () => {
  const { handler } = harness()
  await handler('platform/define', { platform: demoPlatform }, undefined)
  const created = await handler('define', { def: linkDef }, undefined)
  assert.equal(created.ok, true)
  const snapshot = await handler('refresh', { force: true }, undefined)
  assert.equal(snapshot.ok, true)
  assert.equal(typeof snapshot.value.nextDueAt, 'number')
  const metric = snapshot.value.metrics.find(entry => entry.id === 'usage-link')
  assert.equal(metric.status, 'link')
  assert.equal(metric.link.url, linkDef.link.url)

  const updated = await handler('update', { id: 'usage-link', def: { ...linkDef, label: '使用页（改）' } }, undefined)
  assert.equal(updated.ok, true)
  assert.equal(updated.value.def.label, '使用页（改）')

  const removed = await handler('delete', { id: 'usage-link' }, undefined)
  assert.equal(removed.ok, true)
  assert.equal(removed.value.removed, 'usage-link')
})

test('a request definition reads, tests and reports failures', async () => {
  const { handler } = harness({
    fetchImpl: async () => new Response(JSON.stringify({ data: { balance: 12.5 } }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    }),
  })
  await handler('platform/define', { platform: demoPlatform }, undefined)
  const def = {
    id: 'balance',
    label: 'Balance',
    platform: 'demo',
    value: { kind: 'request', method: 'GET', url: 'https://api.test/v1/balance?region={param:region}' },
    extract: { value: '$.data.balance' },
    format: { kind: 'currency' },
    display: { type: 'text' },
    refresh: { intervalSec: 300 },
  }
  assert.equal((await handler('define', { def }, undefined)).ok, true)
  const snapshot = await handler('refresh', { force: true }, undefined)
  const metric = snapshot.value.metrics.find(entry => entry.id === 'balance')
  assert.equal(metric.status, 'ok')
  assert.equal(metric.value, 12.5)

  const tested = await handler('test', { def }, undefined)
  assert.equal(tested.ok, true)
  assert.equal(tested.value.status, 'ok')
  assert.equal(tested.value.values[0].text, '¥12.50')
  assert.equal(Object.prototype.hasOwnProperty.call(tested.value, 'raw'), false)
})

test('a failed request is reported on the metadata item', async () => {
  const { handler } = harness({
    fetchImpl: async () => new Response('nope', { status: 500, headers: { 'content-type': 'text/plain' } }),
  })
  await handler('platform/define', { platform: demoPlatform }, undefined)
  await handler('define', {
    def: {
      id: 'broken', label: 'Broken', platform: 'demo',
      value: { kind: 'request', method: 'GET', url: 'https://api.test/v1' },
      extract: { value: '$.x' }, format: { kind: 'text' }, display: { type: 'text' },
    },
  }, undefined)
  const snapshot = await handler('refresh', { force: true }, undefined)
  const metric = snapshot.value.metrics.find(entry => entry.id === 'broken')
  assert.equal(metric.status, 'error')
})

test('an expression definition needs no request', async () => {
  const { handler } = harness()
  const paramDef = { id: 'region', label: 'Region', platform: 'demo', value: { kind: 'expression', expression: '$demo.region' }, format: { kind: 'text' }, display: { type: 'text' } }
  const fnDef = { id: 'host', label: 'Host', platform: 'demo', value: { kind: 'expression', expression: '$hostInfo(field: "hostname")' }, format: { kind: 'text' }, display: { type: 'text' } }
  await handler('platform/define', { platform: demoPlatform }, undefined)
  assert.equal((await handler('define', { def: paramDef }, undefined)).ok, true)
  assert.equal((await handler('define', { def: fnDef }, undefined)).ok, true)
  const snapshot = await handler('refresh', { force: true }, undefined)
  assert.equal(snapshot.value.metrics.find(entry => entry.id === 'region').text, 'cn')
  assert.equal(typeof snapshot.value.metrics.find(entry => entry.id === 'host').text, 'string')
})

test('a duplicate id and an incompatible display are refused', async () => {
  const { handler } = harness()
  await handler('platform/define', { platform: demoPlatform }, undefined)
  await handler('define', { def: linkDef }, undefined)
  const duplicate = await handler('define', { def: linkDef }, undefined)
  assert.equal(duplicate.ok, false)
  assert.equal(duplicate.error.code, 'duplicate-id')
  const bad = await handler('define', {
    def: { ...linkDef, id: 'bad-display', format: { kind: 'text' }, display: { type: 'badge' } },
  }, undefined)
  assert.equal(bad.ok, false)
  assert.equal(bad.error.code, 'invalid-value')
})

test('settings validate and update the request policy', async () => {
  const { handler } = harness()
  const bad = await handler('settings', { settings: { timeoutMs: 10 } }, undefined)
  assert.equal(bad.ok, false)
  assert.equal(bad.error.code, 'invalid-settings')
  const good = await handler('settings', { settings: { timeoutMs: 5000 } }, undefined)
  assert.equal(good.ok, true)
  assert.equal(good.value.settings.timeoutMs, 5000)
})

test('layout saves and reports revision conflicts', async () => {
  const { handler } = harness()
  const initial = await handler('layout', {}, undefined)
  const layout = { version: 1, zones: defaultZones(), cards: [] }
  const saved = await handler('layout/save', { revision: initial.value.revision, layout }, undefined)
  assert.equal(saved.ok, true)
  assert.equal(saved.value.conflict, false)
  const conflict = await handler('layout/save', { revision: initial.value.revision, layout }, undefined)
  assert.equal(conflict.ok, true)
  assert.equal(conflict.value.conflict, true)
})

test('credentials describe, set and unset only the reference', async () => {
  const { handler, vault } = harness()
  const before = await handler('credential/describe', { ref: 'IC_DEMO' }, undefined)
  assert.equal(before.value.configured, false)
  await handler('credential/set', { ref: 'IC_DEMO', value: 's3cret' }, undefined)
  assert.equal(vault.get('IC_DEMO'), 's3cret')
  const after = await handler('credential/describe', { ref: 'IC_DEMO' }, undefined)
  assert.equal(after.value.configured, true)
  assert.equal(after.value.masked, '****')
  await handler('credential/unset', { ref: 'IC_DEMO' }, undefined)
  assert.equal(vault.has('IC_DEMO'), false)
})

test('deleting a platform reports cross-platform references and leaves consumers unconfigured', async () => {
  const { handler } = harness()
  await handler('platform/define', { platform: demoPlatform }, undefined)
  await handler('platform/define', {
    platform: {
      id: 'other', label: 'Other',
      params: [{ key: 'mirror', label: 'Mirror', type: 'expression', expression: '$demo.region' }],
    },
  }, undefined)
  await handler('define', {
    def: {
      id: 'cross', label: 'Cross', platform: 'other',
      value: { kind: 'expression', expression: '$demo.region' },
      format: { kind: 'text' }, display: { type: 'text' },
    },
  }, undefined)
  const removed = await handler('platform/delete', { id: 'demo' }, undefined)
  assert.equal(removed.ok, true)
  assert.equal(removed.value.affectedParams, 1)
  assert.equal(removed.value.affectedItems, 1)
  const snapshot = await handler('refresh', { force: true }, undefined)
  const metric = snapshot.value.metrics.find(entry => entry.id === 'cross')
  assert.equal(metric.status, 'unconfigured')
})
