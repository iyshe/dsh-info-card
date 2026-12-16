import test from 'node:test'
import assert from 'node:assert/strict'
import { applyImport, exportConfig, planImport } from '../src/client/app/config-io.ts'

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
