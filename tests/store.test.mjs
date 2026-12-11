import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { resolveDataDir } from '../src/host/core/paths.ts'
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
    id: 'm1', label: 'A', preset: 'custom',
    format: { kind: 'text' }, display: { type: 'text' }, extract: { value: '$.a' },
  })
  store.setSettings({ timeoutMs: 5000 })
  const again = new MetricsStore(dir)
  assert.equal(again.defs.length, 1)
  assert.equal(again.defs[0].id, 'm1')
  assert.equal(again.settings.timeoutMs, 5000)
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

test('a corrupt layout is quarantined and yields an empty panel', () => {
  const dir = tempDir()
  writeFileSync(join(dir, 'layout.json'), '[]')
  const store = new LayoutStore(dir)
  const layout = store.load()
  assert.deepEqual(layout.cards, [])
  assert.ok(store.corruptPath)
})

test('the client store defaults to the first tab and keeps a selection', () => {
  const store = createStore({ locale: { getSnapshot: () => ({ active: 'en' }) } })
  assert.equal(store.getSnapshot().tab, 'metrics')
  store.setTab('cards')
  assert.equal(store.getSnapshot().tab, 'cards')
  store.setTab('cards')
  assert.equal(store.getSnapshot().tab, 'cards')
})