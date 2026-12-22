import test from 'node:test'
import assert from 'node:assert/strict'
import { applyImport, exportConfig, importConfigWithConfirmation, nodeScriptsInImport, planImport } from '../src/client/app/config-io.ts'

const colorScript = 'async function (value, ctx) { return "success" }'
const definitions = {
  platforms: [
    { id: 'system', label: 'System', builtin: true, params: [] },
    { id: 'dsh', label: 'DeepSeek Harness', builtin: true, params: [] },
    { id: 'demo', label: 'Demo', builtin: false, params: [] },
  ],
  defs: [
    { id: 'sys-clock', label: 'Time', locked: true, platform: 'system', live: 'time' },
    { id: 'sys-ip', label: 'IP', locked: true, platform: 'system', script: 'async function (ctx) { return "ip" }' },
    { id: 'sys-cpu-usage', label: 'CPU usage', locked: true, platform: 'system', script: 'async function (ctx) { return 0.5 }', display: { type: 'gauge', size: 'small' } },
    { id: 'sys-memory-usage', label: 'Memory usage', locked: true, platform: 'system', script: 'async function (ctx) { return 0.5 }', display: { type: 'gauge', size: 'small' } },
    { id: 'ds-balance', label: 'DeepSeek 余额', locked: true, platform: 'dsh', script: 'async function (ctx) { return "1" }' },
    { id: 'mine', label: 'Mine', platform: 'demo', display: { type: 'text' }, script: 'async function (ctx) { return "ok" }' },
  ],
  builtinColors: { 'sys-clock': colorScript },
}

test('configuration export keeps user entries and built-in color overrides only', () => {
  const exported = exportConfig(definitions, { layout: { version: 2, revision: 1, cards: [] } })
  assert.deepEqual(exported.platforms.map(platform => platform.id), ['demo'])
  assert.deepEqual(exported.defs.map(def => def.id), ['mine'])
  assert.deepEqual(exported.builtinColors, { 'sys-clock': colorScript })
  assert.equal(exported.layout.version, 2)
})

test('configuration export keeps built-in gauge size overrides without exporting built-in definitions', () => {
  const withSizes = {
    ...definitions,
    builtinGaugeSizes: { 'sys-cpu-usage': 'large', 'sys-memory-usage': 'default', 'sys-clock': 'large' },
  }
  const exported = exportConfig(withSizes, { layout: { version: 2, revision: 1, cards: [] } })
  assert.deepEqual(exported.builtinGaugeSizes, { 'sys-cpu-usage': 'large', 'sys-memory-usage': 'default' })
  assert.equal(exported.defs.some(def => def.id === 'sys-cpu-usage' || def.id === 'sys-memory-usage'), false)
  assert.equal(Object.prototype.hasOwnProperty.call(exportConfig(definitions, {}), 'builtinGaugeSizes'), false)
})

test('import planning skips built-ins from old exports but accepts their color overrides', () => {
  const old = {
    version: 2,
    platforms: definitions.platforms,
    defs: definitions.defs.map(def => def.id === 'sys-ip' ? { ...def, colorScript } : def),
    builtinColors: { 'sys-clock': colorScript },
  }
  const plan = planImport(old, definitions)
  assert.deepEqual(plan.platforms.map(platform => platform.id), ['demo'])
  assert.deepEqual(plan.defs.map(def => def.id), ['mine'])
  assert.deepEqual(plan.builtinColors, [
    { id: 'sys-clock', colorScript },
    { id: 'sys-ip', colorScript },
  ])
})

test('import planning accepts gauge size overrides from the map and from interim built-in definitions', () => {
  const fromMap = planImport({
    version: 2,
    defs: [],
    builtinGaugeSizes: { 'sys-cpu-usage': 'large', 'sys-memory-usage': 'huge', 'sys-ip': 'mini' },
  }, definitions)
  assert.deepEqual(fromMap.builtinGaugeSizes, [{ id: 'sys-cpu-usage', size: 'large' }])

  const fromDef = planImport({
    version: 2,
    defs: [
      { id: 'sys-memory-usage', locked: true, display: { type: 'gauge', size: 'mini' } },
      { id: 'mine', label: 'Mine', platform: 'demo', display: { type: 'text' }, script: 'async function (ctx) { return "ok" }' },
    ],
  }, definitions)
  assert.deepEqual(fromDef.builtinGaugeSizes, [{ id: 'sys-memory-usage', size: 'mini' }])
  assert.deepEqual(fromDef.defs.map(def => def.id), ['mine'], 'built-in gauge definitions are never sent back as user data')
})

test('importing an old export never redefines built-in platforms or metadata', async () => {
  const old = {
    version: 2,
    platforms: definitions.platforms,
    defs: definitions.defs,
    builtinColors: { 'sys-clock': colorScript },
    layout: { version: 2, revision: 1, cards: [] },
  }
  const calls = []
  const store = {
    async call(endpoint, payload) {
      calls.push([endpoint, payload])
      return {}
    },
    async loadLayout() {},
    async loadDefinitions() {},
    async loadSnapshot(endpoint) { calls.push(['loadSnapshot', endpoint]) },
  }
  await applyImport(store, old, { definitions, state: { revision: 7 } })
  assert.deepEqual(calls.filter(([endpoint]) => endpoint === 'platform/define').map(([, payload]) => payload.platform.id), ['demo'])
  assert.deepEqual(calls.filter(([endpoint]) => endpoint === 'define').map(([, payload]) => payload.def.id), ['mine'])
  assert.deepEqual(calls.filter(([endpoint]) => endpoint === 'update').map(([, payload]) => payload.id), ['sys-clock'])
  assert.ok(calls.some(([endpoint, payload]) => endpoint === 'layout/save' && payload.revision === 7))
  assert.ok(calls.some(([endpoint, payload]) => endpoint === 'loadSnapshot' && payload === 'snapshot'))
})

test('applying an export sends gauge size overrides as display-only built-in updates', async () => {
  const calls = []
  const store = {
    async call(endpoint, payload) { calls.push([endpoint, payload]); return {} },
    async loadDefinitions() {},
    async loadSnapshot(endpoint) { calls.push(['loadSnapshot', endpoint]) },
  }
  await applyImport(store, { version: 2, builtinGaugeSizes: { 'sys-cpu-usage': 'large' } }, { definitions, state: { revision: 1 } })
  assert.deepEqual(calls.filter(([endpoint]) => endpoint === 'update'), [
    ['update', { id: 'sys-cpu-usage', def: { id: 'sys-cpu-usage', display: { size: 'large' } } }],
  ])
  assert.equal(calls.some(([endpoint]) => endpoint === 'define'), false)
  assert.ok(calls.some(([endpoint, payload]) => endpoint === 'loadSnapshot' && payload === 'snapshot'))
})

test('configuration export and import never carry a preset source or the preset ledger', async () => {
  const preset = {
    id: 'wttr', label: '天气（wttr.in）', builtin: false, preset: 'wttr',
    params: [{ key: 'city', label: '城市', type: 'text', value: '' }],
  }
  const definitionsWithPreset = {
    ...definitions,
    platforms: [...definitions.platforms, preset],
    appliedPresets: { wttr: { outcome: 'seeded', at: 1 } },
  }
  const exported = exportConfig(definitionsWithPreset, {
    layout: { version: 2, revision: 1, cards: [] },
    appliedPresets: { wttr: { outcome: 'seeded', at: 1 } },
  })
  assert.deepEqual(exported.platforms.map(platform => platform.id), ['demo', 'wttr'])
  assert.equal('preset' in exported.platforms.find(platform => platform.id === 'wttr'), false)
  assert.equal('appliedPresets' in exported, false)

  const document = {
    version: 2,
    platforms: [{ ...preset, preset: 'wttr' }],
    defs: [],
    appliedPresets: { wttr: { outcome: 'seeded', at: 1 } },
  }
  const plan = planImport(document, definitions)
  assert.deepEqual(plan.platforms.map(platform => platform.id), ['wttr'])
  assert.equal('preset' in plan.platforms[0], false)
  assert.equal('appliedPresets' in plan, false)

  const calls = []
  const store = {
    async call(endpoint, payload) { calls.push([endpoint, payload]); return {} },
    async loadDefinitions() {},
    async loadSnapshot(endpoint) { calls.push(['loadSnapshot', endpoint]) },
  }
  await applyImport(store, document, { definitions, state: { revision: 1 } })
  const define = calls.find(([endpoint]) => endpoint === 'platform/define')
  assert.ok(define)
  assert.equal(define[1].platform.id, 'wttr')
  assert.equal('preset' in define[1].platform, false)
  assert.equal(calls.some(([, payload]) => payload?.appliedPresets !== undefined), false)
})

function nodeAnalysisStore(calls) {
  return {
    async call(endpoint, payload) {
      calls.push([endpoint, payload])
      if (endpoint === 'script/analyze') {
        return { runtime: payload.source.includes('node') ? 'node' : 'quickjs' }
      }
      return {}
    },
    async loadLayout() { calls.push(['loadLayout']) },
    async loadDefinitions() { calls.push(['loadDefinitions']) },
    async loadSnapshot(endpoint) { calls.push(['loadSnapshot', endpoint]) },
  }
}

test('import preflight finds Node value, color and built-in override functions', async () => {
  const calls = []
  const parsed = {
    version: 2,
    defs: [{
      id: 'node-import',
      label: 'Node import',
      platform: 'demo',
      script: 'async function (ctx, node) { return process.version }',
      colorScript: 'async function (value, ctx, node) { return "success" }',
      display: { type: 'text' },
    }],
    builtinColors: {
      'sys-clock': 'async function (value, ctx, node) { return "default" }',
    },
  }
  const found = await nodeScriptsInImport(nodeAnalysisStore(calls), parsed, definitions)
  assert.deepEqual(found, [
    { id: 'node-import', field: 'script', kind: 'value' },
    { id: 'node-import', field: 'colorScript', kind: 'color' },
    { id: 'sys-clock', field: 'colorScript', kind: 'color' },
  ])
})

test('cancelling a Node import writes nothing, while confirmation applies the import', async () => {
  const parsed = {
    version: 2,
    defs: [{
      id: 'node-import', label: 'Node import', platform: 'demo',
      script: 'async function (ctx, node) { return process.version }',
      display: { type: 'text' },
    }],
    builtinColors: {
      'sys-clock': 'async function (value, ctx, node) { return "default" }',
    },
    layout: { version: 2, revision: 1, cards: [] },
  }
  const cancelledCalls = []
  let prompts = 0
  const cancelled = await importConfigWithConfirmation(nodeAnalysisStore(cancelledCalls), parsed, {
    definitions,
    state: { revision: 1 },
    confirm: async found => {
      prompts += 1
      assert.equal(found.length, 2)
      return false
    },
  })
  assert.equal(prompts, 1)
  assert.equal(cancelled.applied, false)
  assert.deepEqual(cancelledCalls.filter(([endpoint]) => endpoint !== 'script/analyze'), [])

  const acceptedCalls = []
  const accepted = await importConfigWithConfirmation(nodeAnalysisStore(acceptedCalls), parsed, {
    definitions,
    state: { revision: 1 },
    confirm: async () => true,
  })
  assert.equal(accepted.applied, true)
  assert.ok(acceptedCalls.some(([endpoint]) => endpoint === 'define'))
  assert.ok(acceptedCalls.some(([endpoint]) => endpoint === 'update'))
  assert.ok(acceptedCalls.some(([endpoint]) => endpoint === 'layout/save'))
})

test('an import without Node functions does not ask for Node confirmation', async () => {
  const calls = []
  let prompts = 0
  const result = await importConfigWithConfirmation(nodeAnalysisStore(calls), {
    version: 2,
    defs: [{
      id: 'quick-import', label: 'Quick import', platform: 'demo',
      script: 'async function (ctx) { return "ok" }',
      display: { type: 'text' },
    }],
  }, {
    definitions,
    state: { revision: 1 },
    confirm: async () => {
      prompts += 1
      return true
    },
  })
  assert.equal(prompts, 0)
  assert.equal(result.applied, true)
})
