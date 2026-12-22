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

test('built-in color overrides survive a reload and can be cleared', () => {
  const dir = tempDir()
  const store = new MetricsStore(dir)
  const colorScript = 'async function (value, ctx) { return "success" }'
  store.setBuiltinColor('ds-balance', colorScript)
  const reloaded = new MetricsStore(dir)
  assert.equal(reloaded.builtinColors['ds-balance'], colorScript)
  assert.equal(reloaded.toJSON().builtinColors['ds-balance'], colorScript)
  reloaded.setBuiltinColor('ds-balance', '')
  const cleared = new MetricsStore(dir)
  assert.deepEqual(cleared.builtinColors, {})
})

test('built-in gauge size overrides survive a reload, can be cleared and invalid stored values are ignored', () => {
  const dir = tempDir()
  const store = new MetricsStore(dir)
  store.setBuiltinGaugeSize('sys-cpu-usage', 'large')
  const reloaded = new MetricsStore(dir)
  assert.equal(reloaded.builtinGaugeSizes['sys-cpu-usage'], 'large')
  assert.equal(reloaded.toJSON().builtinGaugeSizes['sys-cpu-usage'], 'large')
  reloaded.setBuiltinGaugeSize('sys-cpu-usage', undefined)
  assert.deepEqual(new MetricsStore(dir).builtinGaugeSizes, {})

  writeFileSync(join(dir, 'metrics.json'), JSON.stringify({
    version: 7,
    defs: [],
    builtinGaugeSizes: { 'sys-cpu-usage': 'huge', 'sys-memory-usage': 'mini' },
  }))
  assert.deepEqual(new MetricsStore(dir).builtinGaugeSizes, { 'sys-memory-usage': 'mini' })
  assert.throws(() => new MetricsStore(dir).setBuiltinGaugeSize('sys-cpu-usage', 'huge'), error => error?.code === 'invalid-display')
})

test('an interim gauge-mini definition loads as gauge with size mini', () => {
  const dir = tempDir()
  writeFileSync(join(dir, 'metrics.json'), JSON.stringify({
    version: 7,
    defs: [{ id: 'legacy-gauge', label: 'Legacy', platform: 'demo', script: 'async function (ctx) { return 0.5 }', display: { type: 'gauge-mini' } }],
  }))
  const store = new MetricsStore(dir)
  assert.deepEqual(store.defs[0].display, { type: 'gauge', size: 'mini' })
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

test('the client store drops missing and duplicate cards from a loaded layout', async () => {
  const original = globalThis.fetch
  globalThis.fetch = async () => ({
    status: 200,
    ok: true,
    async json() {
      return {
        ok: true,
        value: {
          layout: {
            version: 2,
            revision: 1,
            zones: {},
            cards: [{ id: 'a' }, null, undefined, { id: 'a' }, { id: 'b' }],
          },
          revision: 1,
        },
      }
    },
  })
  try {
    const store = createStore({ locale: { getSnapshot: () => ({ active: 'en' }) } })
    await store.loadLayout()
    assert.deepEqual(store.getSnapshot().layout.cards.map(card => card.id), ['a', 'b'])
  } finally {
    globalThis.fetch = original
  }
})

test('a cell content layout survives a layout save and reload', () => {
  const dir = tempDir()
  const store = new LayoutStore(dir)
  const initial = store.load()
  const saved = store.save(initial.revision, {
    version: 2,
    revision: initial.revision,
    zones: defaultZones(),
    cards: [{
      id: 'c1',
      zone: 'top-right',
      rows: [{ cells: [{ metric: 'm1', contentLayout: 'stacked' }, { metric: 'm2' }, { metric: 'm3', contentLayout: 'inline' }] }],
    }],
  })
  assert.equal(saved.ok, true)
  assert.deepEqual(saved.layout.cards[0].rows[0].cells, [
    { metric: 'm1', contentLayout: 'stacked' },
    { metric: 'm2' },
    { metric: 'm3', contentLayout: 'inline' },
  ], 'the save response keeps every cell layout')
  const reloaded = new LayoutStore(dir).load()
  assert.deepEqual(reloaded.cards[0].rows[0].cells, saved.layout.cards[0].rows[0].cells, 'a reload keeps them too')
})

test('a cell display label survives a layout save and returned response', () => {
  const dir = tempDir()
  const store = new LayoutStore(dir)
  const initial = store.load()
  const saved = store.save(initial.revision, {
    version: 2,
    revision: initial.revision,
    zones: defaultZones(),
    cards: [{
      id: 'c1',
      zone: 'top-right',
      rows: [{ cells: [{ metric: 'm1', label: '  5小时  ' }, { metric: 'm2', label: '   ' }] }],
    }],
  })
  assert.equal(saved.ok, true)
  assert.deepEqual(saved.layout.cards[0].rows[0].cells, [
    { metric: 'm1', label: '5小时' },
    { metric: 'm2' },
  ], 'the save response returns the trimmed cell label and drops blanks')
  const reloaded = new LayoutStore(dir).load()
  assert.deepEqual(reloaded.cards[0].rows[0].cells, saved.layout.cards[0].rows[0].cells, 'a reload keeps the cell label too')
})

test('a platform and its metadata definitions are written in one store operation', () => {
  const dir = tempDir()
  const store = new MetricsStore(dir)
  const platform = { id: 'demo', label: 'Demo', params: [] }
  const defs = [{
    id: 'm1', label: 'M', platform: 'demo', value: { kind: 'expression', expression: '1' },
    format: { kind: 'count' }, display: { type: 'text' }, refresh: { intervalSec: 300 },
  }]
  const result = store.definePlatformWithDefs(platform, defs)
  assert.equal(result.platform, platform)
  assert.deepEqual(result.defs, defs)
  const reloaded = new MetricsStore(dir)
  assert.deepEqual(reloaded.platforms, [platform])
  assert.deepEqual(reloaded.defs, defs)
})

test('the client store coalesces overlapping card refreshes into one request each', async () => {
  const original = {
    fetch: globalThis.fetch,
    document: globalThis.document,
    window: globalThis.window,
  }
  const bodies = []
  const reply = payload => ({ status: 200, ok: true, async json() { return payload } })
  globalThis.document = {
    visibilityState: 'visible',
    addEventListener() {},
    removeEventListener() {},
    querySelector() { return null },
  }
  globalThis.window = { addEventListener() {}, removeEventListener() {} }
  globalThis.fetch = async (url, init) => {
    const body = JSON.parse(init?.body ?? '{}')
    if (String(url).endsWith('/layout')) {
      return reply({ ok: true, value: { layout: { version: 2, revision: 1, zones: {}, cards: [] }, revision: 1 } })
    }
    if (String(url).endsWith('/refresh')) {
      bodies.push(body)
      return reply({ ok: true, value: { metrics: [], sources: [], nextDueAt: Date.now() + 60_000, revision: 1 } })
    }
    return reply({ ok: false, error: { code: 'not-found', message: 'unknown endpoint' } })
  }
  const tick = () => new Promise(resolve => setTimeout(resolve, 0))
  let dispose
  try {
    const store = createStore({ locale: { getSnapshot: () => ({ active: 'en' }) } })
    dispose = store.start()
    await tick()
    bodies.length = 0
    const first = store.refreshMetrics(['a'])
    const second = store.refreshMetrics(['b'])
    await Promise.all([first, second])
    const scoped = bodies.filter(body => body.metrics !== undefined)
    assert.deepEqual(scoped, [
      { locale: 'en', force: true, metrics: ['a'] },
      { locale: 'en', force: true, metrics: ['b'] },
    ], 'the second card is merged into one follow-up request')
    const count = bodies.length
    await store.refreshMetrics([])
    assert.equal(bodies.length, count, 'an empty target list sends no request')
    dispose()
  } finally {
    dispose?.()
    globalThis.fetch = original.fetch
    globalThis.document = original.document
    globalThis.window = original.window
  }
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

test('the applied preset ledger defaults empty, survives a reload and ignores malformed entries', () => {
  const freshDir = tempDir()
  const fresh = new MetricsStore(freshDir)
  assert.deepEqual(fresh.appliedPresets, {})
  assert.deepEqual(fresh.toJSON().appliedPresets, {})

  const dir = tempDir()
  writeFileSync(join(dir, 'metrics.json'), JSON.stringify({
    version: 7,
    settings: { timeoutMs: 6000 },
    platforms: [{ id: 'demo', label: 'Demo', params: [] }],
    defs: [],
    appliedPresets: {
      wttr: { outcome: 'seeded', at: 123 },
      custom: { outcome: 'existing' },
      broken: 'yes',
      wrong: { outcome: 'maybe' },
      badAt: { outcome: 'seeded', at: 'later' },
      list: [],
    },
  }))
  const store = new MetricsStore(dir)
  assert.equal(store.settings.timeoutMs, 6000)
  assert.deepEqual(store.platforms.map(platform => platform.id), ['demo'])
  assert.deepEqual(store.appliedPresets, {
    wttr: { outcome: 'seeded', at: 123 },
    custom: { outcome: 'existing' },
    badAt: { outcome: 'seeded' },
  })
  assert.deepEqual(store.toJSON().appliedPresets, store.appliedPresets)
})

test('a seeded preset writes its platform, definitions and ledger entry with one persist', () => {
  const dir = tempDir()
  const store = new MetricsStore(dir)
  let persistCalls = 0
  const persist = store.persist.bind(store)
  store.persist = () => {
    persistCalls += 1
    persist()
  }
  const platform = { id: 'demo', label: 'Demo', params: [] }
  const defs = [{
    id: 'demo-a', label: 'A', platform: 'demo', script: 'async function (ctx) { return 1 }',
    display: { type: 'text' },
  }]
  assert.equal(store.applyPresetInstall('demo', { outcome: 'seeded', at: 100, platform, defs }), true)
  assert.equal(persistCalls, 1)
  const written = JSON.parse(readFileSync(join(dir, 'metrics.json'), 'utf8'))
  assert.deepEqual(written.appliedPresets, { demo: { outcome: 'seeded', at: 100 } })
  assert.deepEqual(written.platforms, [platform])
  assert.deepEqual(written.defs, defs)
  const reloaded = new MetricsStore(dir)
  assert.deepEqual(reloaded.appliedPresets, { demo: { outcome: 'seeded', at: 100 } })
  assert.deepEqual(reloaded.platforms, [platform])
  assert.deepEqual(reloaded.defs, defs)
  assert.equal(store.applyPresetInstall('demo', { outcome: 'existing', at: 200 }), false)
  assert.equal(persistCalls, 1, 'an already recorded preset does not write again')
})

test('an existing preset records only the ledger entry, and a failed write rolls back', () => {
  const dir = tempDir()
  const store = new MetricsStore(dir)
  let persistCalls = 0
  const persist = store.persist.bind(store)
  store.persist = () => {
    persistCalls += 1
    persist()
  }
  assert.equal(store.applyPresetInstall('wttr', { outcome: 'existing', at: 7 }), true)
  assert.equal(persistCalls, 1)
  const written = JSON.parse(readFileSync(join(dir, 'metrics.json'), 'utf8'))
  assert.deepEqual(written.appliedPresets, { wttr: { outcome: 'existing', at: 7 } })
  assert.deepEqual(written.platforms, [])
  assert.deepEqual(written.defs, [])

  const failedDir = tempDir()
  const failed = new MetricsStore(failedDir)
  failed.persist = () => {
    throw new Error('disk full')
  }
  assert.throws(() => failed.applyPresetInstall('wttr', {
    outcome: 'seeded',
    platform: { id: 'wttr', label: 'Weather', params: [] },
    defs: [],
  }), /disk full/)
  assert.deepEqual(failed.appliedPresets, {})
  assert.deepEqual(failed.platforms, [])
  assert.deepEqual(new MetricsStore(failedDir).appliedPresets, {})
})

test('the client store reloads definitions when snapshot catalogRevision changes and shows new cards', async () => {
  const original = {
    fetch: globalThis.fetch,
    document: globalThis.document,
    window: globalThis.window,
  }
  let layoutState = { version: 2, revision: 1, zones: {}, cards: [] }
  let catalogRevision = 1
  let definitionsCalls = 0
  const reply = value => ({ status: 200, ok: true, async json() { return { ok: true, value } } })
  globalThis.document = {
    visibilityState: 'visible',
    addEventListener() {},
    removeEventListener() {},
    querySelector() { return null },
  }
  globalThis.window = { addEventListener() {}, removeEventListener() {} }
  globalThis.fetch = async (url) => {
    if (String(url).endsWith('/layout')) {
      return reply({ layout: layoutState, revision: layoutState.revision })
    }
    if (String(url).endsWith('/definitions')) {
      definitionsCalls += 1
      return reply({
        catalogRevision,
        defs: [
          { id: 'demo-a', label: 'A' },
          ...(catalogRevision >= 2 ? [{ id: 'demo-b', label: 'B' }] : []),
        ],
        platforms: [],
        templates: [],
      })
    }
    if (String(url).endsWith('/refresh')) {
      return reply({
        metrics: [],
        sources: [],
        nextDueAt: Date.now() + 60_000,
        revision: layoutState.revision,
        catalogRevision,
      })
    }
    return reply({})
  }
  try {
    const store = createStore({ locale: { getSnapshot: () => ({ active: 'en' }) } })
    await store.loadLayout()
    await store.loadDefinitions()
    assert.equal(definitionsCalls, 1)

    await store.loadSnapshot('refresh', {})
    assert.equal(definitionsCalls, 1, 'an unchanged catalogRevision does not refetch definitions')

    catalogRevision = 2
    await store.loadSnapshot('refresh', {})
    assert.equal(definitionsCalls, 2, 'a changed catalogRevision refetches definitions')
    assert.ok(store.getSnapshot().definitions.defs.some(def => def.id === 'demo-b'))

    layoutState = {
      ...layoutState,
      revision: 2,
      cards: [{ id: 'agent-card', zone: 'top-right', rows: [{ cells: [{ metric: 'demo-b' }] }] }],
    }
    catalogRevision = 3
    await store.loadSnapshot('refresh', {})
    assert.equal(store.getSnapshot().layout.cards.some(card => card.id === 'agent-card'), true)
    assert.equal(definitionsCalls, 3)
  } finally {
    globalThis.fetch = original.fetch
    globalThis.document = original.document
    globalThis.window = original.window
  }
})
