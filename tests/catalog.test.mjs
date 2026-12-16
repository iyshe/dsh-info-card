import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  catalogDefs,
  catalogIds,
  isReservedId,
  mergedDefs,
  migrateBalanceDefinitions,
  pruneBuiltinCollisions,
} from '../src/host/catalog.ts'
import { mergeDeepseekPlatform } from '../src/host/core/migrate.ts'
import { BUILTIN_PLATFORMS, createPresets } from '../src/host/presets/index.ts'
import { validatePlatformScripts, validateScripts } from '../src/host/core/validate.ts'
import { Scheduler } from '../src/host/scheduler.ts'
import { MetricsStore } from '../src/host/stores/metrics-store.ts'
import { LayoutStore, defaultZones } from '../src/host/stores/layout-store.ts'

const EXPECTED = [
  'sys-clock', 'sys-date', 'sys-weekday', 'sys-ip', 'sys-hostname',
  'sys-local-ip', 'sys-os', 'sys-timezone', 'sys-location', 'sys-cpu-usage', 'sys-memory-usage',
  'dsh-version', 'dsh-profile', 'dsh-home', 'dsh-uptime', 'dsh-memory',
  'dsh-node', 'dsh-electron', 'ds-balance',
  'dsh-ds-today-cost', 'dsh-ds-today-tokens',
  'dsh-ds-harness-today-cost', 'dsh-ds-harness-today-tokens',
]

test('catalog exposes the built-in definitions as locked script entries', () => {
  const defs = catalogDefs('en')
  assert.deepEqual(defs.map(def => def.id), EXPECTED)
  for (const def of defs) {
    assert.equal(def.locked, true)
    assert.ok(['system', 'dsh'].includes(def.platform))
    assert.equal(def.value, undefined)
    assert.equal(def.format, undefined)
    assert.equal(def.extract, undefined)
    if (def.live === undefined) {
      assert.equal(typeof def.script, 'string')
      assert.ok(Number.isInteger(def.refresh?.intervalSec), `${def.id} needs an interval`)
    } else {
      assert.equal(def.refresh, undefined, `${def.id} is live and must not refresh`)
    }
  }
})

test('the catalog carries no Ark entries', () => {
  const ids = catalogDefs('en').map(def => def.id)
  for (const id of ['ark-session', 'ark-weekly', 'ark-monthly']) assert.equal(ids.includes(id), false)
})

test('the four DeepSeek usage entries name their scope and format', () => {
  const defs = catalogDefs('en')
  const usage = defs.filter(def => typeof def.script === 'string' && def.script.includes('ctx.integration.dsh.usage'))
  assert.deepEqual(usage.map(def => def.id), [
    'dsh-ds-today-cost', 'dsh-ds-today-tokens',
    'dsh-ds-harness-today-cost', 'dsh-ds-harness-today-tokens',
  ])
  assert.match(usage[0].script, /"account", "today", "cost"/)
  assert.match(usage[2].script, /"dsh", "today", "cost"/)
  assert.deepEqual(usage.map(def => def.script.includes('ctx.util.format.currency') ? 'currency' : 'tokens'), ['currency', 'tokens', 'currency', 'tokens'])
  assert.deepEqual(catalogDefs('zh-CN').filter(def => typeof def.script === 'string' && def.script.includes('ctx.integration.dsh.usage')).map(def => def.label), [
    '今日消费', '今日 Tokens', 'Harness Key 今日消费', 'Harness Key 今日 Tokens',
  ])
})

test('DeepSeek balance is a built-in DSH metadata entry', () => {
  const balance = catalogDefs('zh-CN').find(def => def.id === 'ds-balance')
  assert.notEqual(balance, undefined)
  assert.equal(balance.label, 'DeepSeek 余额')
  assert.equal(balance.platform, 'dsh')
  assert.match(balance.script, /ctx\.integration\.dsh\.balance/)
  assert.equal(catalogDefs('en').find(def => def.id === 'ds-balance').label, 'DeepSeek balance')
})

test('the location entry references the system parameter and refreshes hourly', () => {
  const def = catalogDefs('en').find(entry => entry.id === 'sys-location')
  assert.notEqual(def, undefined)
  assert.equal(def.platform, 'system')
  assert.match(def.script, /ctx\.system\.location/)
  assert.equal(def.refresh.intervalSec, 3600)
  assert.equal(catalogDefs('zh-CN').find(entry => entry.id === 'sys-location').label, '位置')
})

test('whole-machine usage entries are five-second gauges backed by ctx.system', () => {
  for (const [id, helper, en, zh] of [
    ['sys-cpu-usage', 'cpuUsage', 'CPU usage', 'CPU 使用率'],
    ['sys-memory-usage', 'memoryUsage', 'Memory usage', '内存使用率'],
  ]) {
    const def = catalogDefs('en').find(entry => entry.id === id)
    assert.notEqual(def, undefined)
    assert.equal(def.platform, 'system')
    assert.equal(def.display.type, 'gauge')
    assert.equal(def.display.size, 'small')
    assert.equal(def.refresh.intervalSec, 5)
    assert.equal(def.locked, true)
    assert.equal(def.label, en)
    assert.match(def.script, new RegExp(`ctx\\.system\\.${helper}`))
    assert.equal(catalogDefs('zh-CN').find(entry => entry.id === id).label, zh)
  }
})

test('live entries are the three clock faces', () => {
  const live = catalogDefs('en').filter(def => def.live !== undefined)
  assert.deepEqual(live.map(def => [def.id, def.live]), [
    ['sys-clock', 'time'],
    ['sys-date', 'date'],
    ['sys-weekday', 'weekday'],
  ])
})

test('catalog labels follow the requested locale', () => {
  assert.equal(catalogDefs('zh-CN').find(def => def.id === 'sys-clock').label, '时间')
  assert.equal(catalogDefs('zh-CN').find(def => def.id === 'dsh-version').label, 'DSH 版本')
  assert.equal(catalogDefs('en-US').find(def => def.id === 'sys-clock').label, 'Time')
  assert.equal(catalogDefs('en-US').find(def => def.id === 'dsh-memory').label, 'Memory')
})

test('every built-in metadata script and system parameter compiles', async () => {
  for (const def of catalogDefs('en')) {
    assert.deepEqual(await validateScripts(def), { ok: true }, def.id)
  }
  for (const platform of BUILTIN_PLATFORMS) {
    assert.deepEqual(await validatePlatformScripts(platform), { ok: true }, platform.id)
  }
})

test('built-in ids form a reserved namespace while weather- and ark- ids are not reserved', () => {
  const ids = catalogIds()
  assert.equal(ids.size, EXPECTED.length)
  for (const id of EXPECTED) assert.equal(isReservedId(id), true)
  assert.equal(isReservedId('ark-session'), false)
  assert.equal(isReservedId('weather-custom'), false)
  assert.equal(isReservedId('my-sys-clock'), false)
})

test('merged definitions put the catalog first and keep the user items', () => {
  const store = { defs: [{ id: 'mine', label: 'my item' }] }
  const merged = mergedDefs(store, 'en')
  assert.equal(merged.length, EXPECTED.length + 1)
  assert.equal(merged[merged.length - 1].id, 'mine')
  assert.equal(merged[0].id, 'sys-clock')
})

test('prune removes colliding stored definitions once and leaves the rest alone', () => {
  const dir = mkdtempSync(join(tmpdir(), 'info-card-catalog-'))
  const store = new MetricsStore(dir)
  store.seed([
    { id: 'sys-clock', label: '当前时间', platform: 'system' },
    { id: 'mine', label: '我的', platform: 'system' },
  ])
  assert.deepEqual(pruneBuiltinCollisions(store), ['sys-clock'])
  assert.deepEqual(store.defs.map(def => def.id), ['mine'])
  const before = readFileSync(join(dir, 'metrics.json'), 'utf8')
  assert.deepEqual(pruneBuiltinCollisions(store), [])
  assert.equal(readFileSync(join(dir, 'metrics.json'), 'utf8'), before)
})

test('built-in color overrides persist separately from the catalog definitions', () => {
  const dir = mkdtempSync(join(tmpdir(), 'info-card-catalog-color-'))
  const store = new MetricsStore(dir)
  const colorScript = 'async function (value, ctx) { return "success" }'
  store.setBuiltinColor('sys-clock', colorScript)
  const clock = mergedDefs(store, 'en').find(def => def.id === 'sys-clock')
  assert.equal(clock.colorScript, colorScript)
  assert.deepEqual(JSON.parse(readFileSync(join(dir, 'metrics.json'), 'utf8')).defs, [])
  const reloaded = new MetricsStore(dir)
  assert.equal(reloaded.builtinColors['sys-clock'], colorScript)
  assert.equal(mergedDefs(reloaded, 'en').find(def => def.id === 'sys-clock').colorScript, colorScript)
})

test('built-in gauge sizes default to small and persist as per-id overrides', () => {
  const dir = mkdtempSync(join(tmpdir(), 'info-card-catalog-gauge-size-'))
  const store = new MetricsStore(dir)
  store.setBuiltinGaugeSize('sys-cpu-usage', 'large')
  const cpu = mergedDefs(store, 'en').find(def => def.id === 'sys-cpu-usage')
  const memory = mergedDefs(store, 'en').find(def => def.id === 'sys-memory-usage')
  assert.equal(cpu.display.size, 'large')
  assert.equal(memory.display.size, 'small')
  assert.deepEqual(JSON.parse(readFileSync(join(dir, 'metrics.json'), 'utf8')).defs, [])
  const reloaded = new MetricsStore(dir)
  assert.equal(reloaded.builtinGaugeSizes['sys-cpu-usage'], 'large')
  assert.equal(mergedDefs(reloaded, 'en').find(def => def.id === 'sys-cpu-usage').display.size, 'large')
  assert.equal(catalogDefs('en', undefined, { 'sys-memory-usage': 'mini' }).find(def => def.id === 'sys-memory-usage').display.size, 'mini')
  assert.equal(catalogDefs('en', undefined, { 'sys-memory-usage': 'huge' }).find(def => def.id === 'sys-memory-usage').display.size, 'small')
})

test('prune keeps a colliding stored color function as a built-in override', () => {
  const dir = mkdtempSync(join(tmpdir(), 'info-card-catalog-prune-color-'))
  const store = new MetricsStore(dir)
  const colorScript = 'async function (value, ctx) { return "warn" }'
  store.seed([{ id: 'sys-clock', label: 'Time', platform: 'system', colorScript }])
  assert.deepEqual(pruneBuiltinCollisions(store), ['sys-clock'])
  assert.equal(store.builtinColors['sys-clock'], colorScript)
  assert.equal(mergedDefs(store, 'en').find(def => def.id === 'sys-clock').colorScript, colorScript)
})

test('stored DeepSeek balance definitions move onto the built-in entry and cards follow', () => {
  const dir = mkdtempSync(join(tmpdir(), 'info-card-balance-migrate-'))
  const store = new MetricsStore(dir)
  const colorScript = 'async function (value, ctx) { return "success" }'
  store.seed([
    {
      id: 'miv8hza', label: 'deepseek余额', platform: 'dsh',
      script: 'async function (ctx) { return await ctx.integration.dsh.balance() }',
      display: { type: 'text' }, colorScript,
    },
    {
      id: 'mine', label: 'Mine', platform: 'dsh',
      script: 'async function (ctx) { return "1" }', display: { type: 'text' },
    },
  ])
  const layout = new LayoutStore(dir)
  const initial = layout.load()
  layout.save(initial.revision, {
    version: 2,
    zones: defaultZones(),
    cards: [{
      id: 'c1', zone: 'top-right',
      rows: [{ cells: [{ metric: 'miv8hza' }, { metric: 'mine' }] }],
    }],
  })
  const result = migrateBalanceDefinitions(store, layout)
  assert.deepEqual(result, { defs: ['miv8hza'], cards: ['c1'] })
  assert.deepEqual(store.defs.map(def => def.id), ['mine'])
  assert.equal(store.builtinColors['ds-balance'], colorScript)
  assert.deepEqual(layout.load().cards[0].rows[0].cells.map(cell => cell.metric), ['ds-balance', 'mine'])
  const revision = layout.load().revision
  const before = readFileSync(join(dir, 'metrics.json'), 'utf8')
  assert.deepEqual(migrateBalanceDefinitions(store, layout), { defs: [], cards: [] })
  assert.equal(layout.load().revision, revision)
  assert.equal(readFileSync(join(dir, 'metrics.json'), 'utf8'), before)
})

test('a snapshot resolves catalog ids against platform runtimes', () => {
  const defs = mergedDefs({ defs: [] }, 'en')
  const runtimesById = new Map(createPresets().map(preset => [preset.id, preset]))
  const snapshot = new Scheduler().snapshot(defs, runtimesById)
  const clock = snapshot.metrics.find(metric => metric.id === 'sys-clock')
  assert.equal(clock.platform, 'system')
  assert.equal(clock.label, 'Time')
})

test('stored deepseek definitions move to the dsh platform once', () => {
  const dir = mkdtempSync(join(tmpdir(), 'info-card-merge-'))
  const store = new MetricsStore(dir)
  store.seed([
    { id: 'ds-balance', label: '余额', preset: 'deepseek', interface: 'account-balance', fields: { includeBonus: true } },
    { id: 'mine', label: '我的', preset: 'system', interface: 'clock' },
  ])
  assert.deepEqual(mergeDeepseekPlatform(store), ['ds-balance'])
  assert.equal(store.defs[0].preset, 'dsh')
  const before = readFileSync(join(dir, 'metrics.json'), 'utf8')
  assert.deepEqual(mergeDeepseekPlatform(store), [])
  assert.equal(readFileSync(join(dir, 'metrics.json'), 'utf8'), before)
})
