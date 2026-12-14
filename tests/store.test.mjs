import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { resolveDataDir } from '../src/host/core/paths.ts'
import { migrateDataV2 } from '../src/host/core/migrate.ts'
import { MetricsStore } from '../src/host/stores/metrics-store.ts'
import { LayoutStore, defaultZones } from '../src/host/stores/layout-store.ts'
import { createStore } from '../src/client/app/store.ts'

function tempDir() {
  return mkdtempSync(join(tmpdir(), 'info-card-'))
}

test('configured dataDir wins when writable', () => {
  const root = tempDir()
  const pluginDir = join(root, 'plugin')
  mkdirSync(pluginDir)
  const configured = join(root, 'custom-data')
  const result = resolveDataDir({ configured, pluginDir })
  assert.equal(result.source, 'config')
  assert.equal(result.dir, configured)
})

test('unwritable configured directory falls back to the plugin directory', () => {
  const root = tempDir()
  const pluginDir = join(root, 'plugin')
  mkdirSync(pluginDir)
  const blocker = join(root, 'blocked')
  writeFileSync(blocker, 'x')
  const result = resolveDataDir({ configured: join(blocker, 'data'), pluginDir })
  assert.equal(result.source, 'plugin')
  assert.equal(result.dir, join(pluginDir, 'data'))
  assert.ok(result.reasons.some(reason => reason.includes('configured')))
})

test('unwritable plugin directory falls back to the profile directory', () => {
  const root = tempDir()
  const blocker = join(root, 'plugin-file')
  writeFileSync(blocker, 'x')
  const profileRoot = join(root, 'profile')
  const result = resolveDataDir({ pluginDir: blocker, profileRoot })
  assert.equal(result.source, 'profile')
  assert.equal(result.dir, join(profileRoot, 'data', 'info-card'))
  assert.ok(result.reasons.some(reason => reason.includes('plugin directory')))
})

test('a corrupt metrics document is quarantined and the store starts empty', () => {
  const dir = tempDir()
  writeFileSync(join(dir, 'metrics.json'), '{not json')
  const store = new MetricsStore(dir)
  assert.deepEqual(store.defs, [])
  assert.ok(store.corruptPath)
})

test('definitions and settings survive a reload', () => {
  const dir = tempDir()
  const store = new MetricsStore(dir)
  store.define({
    id: 'm1', label: 'A', preset: 'system', interface: 'clock', fields: { mode: 'time' },
    format: { kind: 'text' }, display: { type: 'text' }, extract: { value: '$.a' },
  })
  store.setSettings({ timeoutMs: 5000 })
  const again = new MetricsStore(dir)
  assert.equal(again.defs.length, 1)
  assert.equal(again.defs[0].id, 'm1')
  assert.equal(again.settings.timeoutMs, 5000)
})

test('the retired global refresh interval is ignored, not migrated', () => {
  const dir = tempDir()
  writeFileSync(join(dir, 'metrics.json'), JSON.stringify({
    version: 1,
    settings: { refreshMinIntervalMs: 10_000, timeoutMs: 5000, allowHttp: true },
    defs: [],
  }))
  const store = new MetricsStore(dir)
  assert.equal('refreshMinIntervalMs' in store.settings, false)
  assert.equal(store.settings.timeoutMs, 5000)
  const merged = store.setSettings({ refreshMinIntervalMs: 20_000 })
  assert.equal('refreshMinIntervalMs' in merged, false)
})

test('layout save uses the revision and reports conflicts', () => {
  const dir = tempDir()
  const store = new LayoutStore(dir)
  const first = store.load()
  assert.equal(first.revision, 1)
  const layout = { version: 1, zones: defaultZones(), cards: [] }
  const saved = store.save(first.revision, layout)
  assert.equal(saved.ok, true)
  assert.equal(saved.layout.revision, 2)
  const conflict = store.save(1, layout)
  assert.equal(conflict.conflict, true)
  assert.equal(conflict.layout.revision, 2)
})

test('legacy cards normalize to rows on load and save as version 2', () => {
  const dir = tempDir()
  writeFileSync(join(dir, 'layout.json'), JSON.stringify({
    version: 1,
    revision: 4,
    zones: defaultZones(),
    cards: [
      { id: 'a', zone: 'top-right', metrics: ['m1', 'm2'], layout: 'rows' },
      { id: 'b', zone: 'top-right', metrics: ['m1', 'm2'], layout: 'inline' },
    ],
    seeded: true,
  }))
  const store = new LayoutStore(dir)
  const loaded = store.load()
  assert.equal(loaded.version, 2)
  assert.deepEqual(loaded.cards[0].rows, [{ cells: [{ metric: 'm1' }] }, { cells: [{ metric: 'm2' }] }])
  assert.deepEqual(loaded.cards[1].rows, [{ cells: [{ metric: 'm1' }, { metric: 'm2' }] }])
  assert.equal('metrics' in loaded.cards[0], false)
  const saved = store.save(loaded.revision, loaded)
  assert.equal(saved.ok, true)
  const written = JSON.parse(readFileSync(join(dir, 'layout.json'), 'utf8'))
  assert.equal(written.version, 2)
  assert.deepEqual(written.cards[1].rows, [{ cells: [{ metric: 'm1' }, { metric: 'm2' }] }])
  assert.equal('metrics' in written.cards[1], false)
  assert.equal('layout' in written.cards[1], false)
})

test('migration runs before the stores and loads cleanly', () => {
  const dir = tempDir()
  writeFileSync(join(dir, 'metrics.json'), JSON.stringify({
    version: 1,
    settings: { refreshMinIntervalMs: 180_000 },
    defs: [
      { id: 'custom-1', label: 'Old', preset: 'custom', interface: 'http', format: { kind: 'text' }, display: { type: 'text' }, extract: { value: '$' }, request: { url: 'https://example.com' } },
      { id: 'm1', label: 'A', preset: 'system', interface: 'clock', fields: { mode: 'time' }, format: { kind: 'text' }, display: { type: 'text' }, extract: { value: '$' } },
    ],
  }))
  writeFileSync(join(dir, 'layout.json'), JSON.stringify({
    version: 1, revision: 3, zones: defaultZones(),
    cards: [{ id: 'c1', zone: 'top-right', metrics: ['m1', 'custom-1'], layout: 'rows' }],
  }))
  migrateDataV2(dir)
  const store = new MetricsStore(dir)
  assert.equal(store.load().version, 2)
  assert.deepEqual(store.defs.map(def => def.id), ['m1'])
  const layout = new LayoutStore(dir).load()
  assert.deepEqual(layout.cards[0].rows, [{ cells: [{ metric: 'm1' }] }])
  assert.equal(migrateDataV2(dir).migrated, false)
})

test('a corrupt layout is quarantined and yields an empty panel', () => {
  const dir = tempDir()
  writeFileSync(join(dir, 'layout.json'), '[]')
  const store = new LayoutStore(dir)
  const layout = store.load()
  assert.deepEqual(layout.cards, [])
  assert.ok(store.corruptPath)
})

test('the client store defaults to the platforms tab and keeps a selection', () => {
  const store = createStore({ locale: { getSnapshot: () => ({ active: 'en' }) } })
  assert.equal(store.getSnapshot().tab, 'platforms')
  store.setTab('cards')
  assert.equal(store.getSnapshot().tab, 'cards')
  store.setTab('cards')
  assert.equal(store.getSnapshot().tab, 'cards')
})

test('a literal built-in field survives a reload unchanged', () => {
  const dir = tempDir()
  const store = new MetricsStore(dir)
  store.seed([{
    id: 'weather', label: 'Weather', preset: 'wttr', interface: 'current-temp',
    fields: { city: '北京' }, format: { kind: 'text' }, display: { type: 'text' }, extract: { value: '$' },
  }])
  const reloaded = new MetricsStore(dir)
  assert.deepEqual(reloaded.defs[0].fields, { city: '北京' })
})
