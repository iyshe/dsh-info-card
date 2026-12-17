import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { seedCard, seedDefs, seedPlatforms } from '../src/host/seeds.ts'
import { MetricsStore } from '../src/host/stores/metrics-store.ts'
import { LayoutStore } from '../src/host/stores/layout-store.ts'
import { createPresets, presetCatalog } from '../src/host/presets/index.ts'
import { validateDef, validateLayout, validateScripts } from '../src/host/core/validate.ts'
import { apply } from '../src/index.ts'

test('seed definitions pass save-time validation', () => {
  const catalog = presetCatalog(createPresets(seedPlatforms()))
  for (const def of seedDefs()) {
    const checked = validateDef(def, { platforms: catalog })
    assert.equal(checked.ok, true, `${def.id}: ${checked.error?.message ?? ''}`)
  }
})

test('seed script definitions compile', async () => {
  for (const def of seedDefs()) {
    assert.deepEqual(await validateScripts(def), { ok: true }, def.id)
  }
})

test('seed platforms are valid namespaces', () => {
  const ark = seedPlatforms().find(platform => platform.id === 'ark')
  assert.notEqual(ark, undefined)
  assert.deepEqual(ark.params.map(param => [param.key, param.type]), [
    ['region', 'select'], ['accessKeyId', 'text'], ['secretAccessKey', 'secret'],
  ])
  const wttr = seedPlatforms().find(platform => platform.id === 'wttr')
  assert.deepEqual(wttr.params.map(param => [param.key, param.type, param.value]), [['city', 'text', '']])
})

test('seed card is a valid layout', () => {
  const checked = validateLayout({ version: 2, revision: 1, zones: {}, cards: [seedCard()] })
  assert.equal(checked.ok, true)
})

test('a fresh startup seeds only the preset weather platform and metadata', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'info-card-fresh-'))
  await apply({ get: () => undefined, inject: () => {} }, { dataDir: dir })
  const state = JSON.parse(readFileSync(join(dir, 'metrics.json'), 'utf8'))
  assert.equal(state.version, 7)
  assert.deepEqual(state.platforms.map(platform => platform.id), ['wttr'])
  assert.equal(state.platforms[0].preset, 'wttr')
  assert.equal(state.defs.length, 7)
  assert.ok(state.defs.every(def => def.platform === 'wttr'))
  assert.equal(state.defs.some(def => def.platform === 'ark'), false)
  assert.equal(state.appliedPresets.wttr.outcome, 'seeded')
  assert.deepEqual(state.builtinColors, {})
  assert.equal(state.balanceMigrated, true)
  const layoutState = JSON.parse(readFileSync(join(dir, 'layout.json'), 'utf8'))
  assert.equal(layoutState.cards.length, 1)
})

test('metrics and platforms seed only once and survive a reload', () => {
  const dir = mkdtempSync(join(tmpdir(), 'info-card-seed-'))
  const store = new MetricsStore(dir)
  assert.equal(store.seed(seedDefs()), true)
  assert.equal(store.seed(seedDefs()), false)
  assert.equal(store.seedPlatforms(seedPlatforms()), true)
  assert.equal(store.seedPlatforms(seedPlatforms()), false)
  const again = new MetricsStore(dir)
  assert.equal(again.defs.length, seedDefs().length)
  assert.deepEqual(again.platforms.map(platform => platform.id), ['ark', 'wttr'])
})

test('layout seed only once and keeps the default card', () => {
  const dir = mkdtempSync(join(tmpdir(), 'info-card-seed-layout-'))
  const store = new LayoutStore(dir)
  assert.equal(store.seed(seedCard()), true)
  assert.equal(store.seed(seedCard()), false)
  const layout = store.load()
  assert.equal(layout.cards.length, 1)
  assert.deepEqual(layout.cards[0].rows, [
    { cells: [{ metric: 'sys-clock' }] },
    { cells: [{ metric: 'ds-balance' }] },
    { cells: [{ metric: 'sys-ip' }] },
  ])
})
