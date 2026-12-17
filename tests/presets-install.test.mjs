/** Startup preset installer: one-time materialization, ledger and failure isolation. */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { MetricsStore } from '../src/host/stores/metrics-store.ts'
import { installPresetPlatforms } from '../src/host/presets/install.ts'
import { getTemplate } from '../src/host/templates/index.ts'

const WEATHER_IDS = [
  'weather-current-temp',
  'weather-feels-like',
  'weather-humidity',
  'weather-wind',
  'weather-condition',
  'weather-today-range',
  'weather-tomorrow-range',
]

function makeStore() {
  const dir = mkdtempSync(join(tmpdir(), 'info-card-preset-install-'))
  return { dir, store: new MetricsStore(dir) }
}

test('a fresh install materializes the weather preset with its ledger entry in one write', async () => {
  const { dir, store } = makeStore()
  let writes = 0
  const persist = store.persist.bind(store)
  store.persist = () => {
    writes += 1
    persist()
  }
  const errors = []
  const result = await installPresetPlatforms(store, { onError: (id, error) => errors.push([id, error]) })
  assert.deepEqual(errors, [])
  assert.deepEqual(result, [{ presetId: 'wttr', outcome: 'seeded' }])
  assert.equal(writes, 1)
  assert.deepEqual(store.platforms.map(platform => platform.id), ['wttr'])
  const platform = store.platforms[0]
  assert.equal(platform.preset, 'wttr')
  assert.equal(platform.label, '天气（wttr.in）')
  assert.deepEqual(platform.params.map(param => param.key), ['city'])
  assert.equal(store.defs.length, 7)
  assert.ok(store.defs.every(def => def.platform === 'wttr'))
  assert.deepEqual(store.defs.map(def => def.id).sort(), [...WEATHER_IDS].sort())
  assert.equal(store.appliedPresets.wttr.outcome, 'seeded')
  assert.equal(typeof store.appliedPresets.wttr.at, 'number')
  const written = JSON.parse(readFileSync(join(dir, 'metrics.json'), 'utf8'))
  assert.deepEqual(Object.keys(written.appliedPresets), ['wttr'])
  assert.equal(written.platforms.length, 1)
  assert.equal(written.platforms[0].preset, 'wttr')
  assert.equal(written.defs.length, 7)

  const reloaded = new MetricsStore(dir)
  const second = await installPresetPlatforms(reloaded)
  assert.deepEqual(second, [])
  assert.equal(reloaded.platforms.length, 1)
  assert.equal(reloaded.defs.length, 7)
})

test('an existing matching platform is only recorded and never overwritten or filled in', async () => {
  const { store } = makeStore()
  const own = { id: 'wttr', label: 'My weather', params: [{ key: 'city', label: 'City', type: 'text', value: 'Paris' }] }
  store.definePlatform(own)
  const result = await installPresetPlatforms(store)
  assert.deepEqual(result, [{ presetId: 'wttr', outcome: 'existing' }])
  assert.deepEqual(store.platforms, [own])
  assert.equal('preset' in store.platforms[0], false)
  assert.equal(store.defs.length, 0)
  assert.equal(store.appliedPresets.wttr.outcome, 'existing')
  const reloaded = new MetricsStore(store.dir)
  assert.deepEqual(await installPresetPlatforms(reloaded), [])
  assert.deepEqual(reloaded.platforms, [own])
})

test('orphan metadata pointing at the preset platform counts as an existing trace', async () => {
  const { store } = makeStore()
  const orphan = {
    id: 'weather-current-temp',
    label: 'Orphan',
    platform: 'wttr',
    script: 'async function (ctx) { return "1" }',
    display: { type: 'text' },
  }
  store.define(orphan)
  const result = await installPresetPlatforms(store)
  assert.deepEqual(result, [{ presetId: 'wttr', outcome: 'existing' }])
  assert.equal(store.platforms.length, 0)
  assert.deepEqual(store.defs, [orphan])
  assert.equal(store.appliedPresets.wttr.outcome, 'existing')
})

test('metadata ids owned by another platform are uniquified without counting as an existing preset', async () => {
  const { store } = makeStore()
  store.definePlatform({ id: 'mywx', label: 'My weather', params: [] })
  const own = {
    id: 'weather-current-temp',
    label: 'My current temp',
    platform: 'mywx',
    script: 'async function (ctx) { return "own" }',
    display: { type: 'text' },
  }
  store.define(own)
  const result = await installPresetPlatforms(store)
  assert.deepEqual(result, [{ presetId: 'wttr', outcome: 'seeded' }])
  assert.deepEqual(store.platforms.map(platform => platform.id), ['mywx', 'wttr'])
  assert.equal(store.defs.length, 8)
  assert.equal(store.defs[0].id, 'weather-current-temp')
  assert.equal(store.defs[0].platform, 'mywx')
  assert.equal(store.defs[0].label, 'My current temp')
  const seeded = store.defs.filter(def => def.platform === 'wttr')
  assert.equal(seeded.length, 7)
  const conflicted = seeded.find(def => def.id.startsWith('weather-current-temp-'))
  assert.ok(conflicted)
  assert.notEqual(conflicted.id, 'weather-current-temp')
  assert.equal(seeded.some(def => def.id === 'weather-current-temp'), false)
})

test('one broken preset writes nothing, does not block another preset and retries after a fix', async () => {
  const { dir, store } = makeStore()
  const broken = {
    id: 'broken-preset',
    preset: true,
    label: { zh: '坏预置', en: 'Broken preset' },
    description: { zh: '坏预置', en: 'Broken preset' },
    platform: {
      id: 'broken-preset',
      label: { zh: '坏预置', en: 'Broken preset' },
      params: [],
    },
    defs: [{
      id: 'broken-def',
      label: { zh: '坏元信息', en: 'Broken metadata' },
      script: 'async function (ctx) {',
      display: { type: 'text' },
    }],
  }
  const errors = []
  const result = await installPresetPlatforms(store, {
    templates: [broken, getTemplate('wttr')],
    onError: (id, error) => errors.push([id, error?.code ?? error?.message]),
  })
  assert.deepEqual(result, [{ presetId: 'wttr', outcome: 'seeded' }])
  assert.equal(errors.length, 1)
  assert.equal(errors[0][0], 'broken-preset')
  assert.equal(store.platforms.some(platform => platform.id === 'broken-preset'), false)
  assert.equal(store.defs.some(def => def.id === 'broken-def'), false)
  assert.equal('broken-preset' in store.appliedPresets, false)
  assert.equal(store.appliedPresets.wttr.outcome, 'seeded')
  assert.equal(JSON.parse(readFileSync(join(dir, 'metrics.json'), 'utf8')).appliedPresets['broken-preset'], undefined)

  const fixed = {
    ...broken,
    defs: [{ ...broken.defs[0], script: 'async function (ctx) { return "ok" }' }],
  }
  const reloaded = new MetricsStore(dir)
  const retryErrors = []
  const retry = await installPresetPlatforms(reloaded, {
    templates: [fixed, getTemplate('wttr')],
    onError: (id, error) => retryErrors.push([id, error]),
  })
  assert.deepEqual(retryErrors, [])
  assert.deepEqual(retry, [{ presetId: 'broken-preset', outcome: 'seeded' }])
  assert.equal(reloaded.platforms.find(platform => platform.id === 'broken-preset').preset, 'broken-preset')
  assert.equal(reloaded.platforms.find(platform => platform.id === 'broken-preset').label, '坏预置')
  assert.equal(reloaded.defs.find(def => def.id === 'broken-def').label, '坏元信息')
  assert.equal(reloaded.defs.length, 8)
})

test('a write failure is not recorded and a later startup retries the preset', async () => {
  const { dir, store } = makeStore()
  const original = store.applyPresetInstall.bind(store)
  let fail = true
  store.applyPresetInstall = (...args) => {
    if (fail) {
      fail = false
      throw new Error('disk full')
    }
    return original(...args)
  }
  const errors = []
  const result = await installPresetPlatforms(store, { onError: (id, error) => errors.push([id, error.message]) })
  assert.deepEqual(result, [])
  assert.deepEqual(errors, [['wttr', 'disk full']])
  assert.deepEqual(store.platforms, [])
  assert.deepEqual(store.defs, [])
  assert.deepEqual(store.appliedPresets, {})
  assert.deepEqual(new MetricsStore(dir).appliedPresets, {})

  const reloaded = new MetricsStore(dir)
  const retry = await installPresetPlatforms(reloaded)
  assert.deepEqual(retry, [{ presetId: 'wttr', outcome: 'seeded' }])
  assert.equal(reloaded.platforms.length, 1)
  assert.equal(reloaded.defs.length, 7)
})
