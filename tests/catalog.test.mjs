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
  pruneBuiltinCollisions,
} from '../src/host/catalog.ts'
import { mergeDeepseekPlatform } from '../src/host/core/migrate.ts'
import { createPresets } from '../src/host/presets/index.ts'
import { Scheduler } from '../src/host/scheduler.ts'
import { MetricsStore } from '../src/host/stores/metrics-store.ts'

const EXPECTED = [
  'sys-clock', 'sys-date', 'sys-weekday', 'sys-ip', 'sys-hostname',
  'sys-local-ip', 'sys-os', 'sys-timezone', 'sys-location',
  'dsh-version', 'dsh-profile', 'dsh-home', 'dsh-uptime', 'dsh-memory',
  'dsh-node', 'dsh-electron',
  'dsh-ds-today-cost', 'dsh-ds-today-tokens',
  'dsh-ds-harness-today-cost', 'dsh-ds-harness-today-tokens',
]

test('catalog exposes nine system and eleven harness definitions', () => {
  const defs = catalogDefs('en')
  assert.deepEqual(defs.map(def => def.id), EXPECTED)
  for (const def of defs) {
    assert.equal(def.locked, true)
    assert.ok(def.preset === 'system' || def.preset === 'dsh')
    assert.deepEqual(def.extract, { value: '$' })
    if (def.format.live === undefined) {
      assert.ok(Number.isInteger(def.refresh?.intervalSec), `${def.id} needs an interval`)
      assert.ok(def.refresh.intervalSec >= 30 && def.refresh.intervalSec <= 86_400)
    } else {
      assert.equal(def.refresh, undefined, `${def.id} is live and must not refresh`)
    }
  }
})

test('the four DeepSeek usage entries name their scope and format', () => {
  const defs = catalogDefs('en')
  const usage = defs.filter(def => def.interface === 'usage')
  assert.deepEqual(usage.map(def => def.id), [
    'dsh-ds-today-cost', 'dsh-ds-today-tokens',
    'dsh-ds-harness-today-cost', 'dsh-ds-harness-today-tokens',
  ])
  assert.deepEqual(usage.map(def => [def.preset, def.fields.scope, def.fields.window, def.fields.metric, def.format.kind]), [
    ['dsh', 'account', 'today', 'cost', 'currency'],
    ['dsh', 'account', 'today', 'tokens', 'tokens'],
    ['dsh', 'dsh', 'today', 'cost', 'currency'],
    ['dsh', 'dsh', 'today', 'tokens', 'tokens'],
  ])
  assert.deepEqual(usage.map(def => def.display), [
    { type: 'text', options: {} }, { type: 'text', options: {} },
    { type: 'text', options: {} }, { type: 'text', options: {} },
  ])
  assert.equal(usage.every(def => def.refresh.intervalSec === 300), true)
  assert.deepEqual(catalogDefs('zh-CN').filter(def => def.interface === 'usage').map(def => def.label), [
    '今日消费', '今日 Tokens', 'Harness Key 今日消费', 'Harness Key 今日 Tokens',
  ])
  assert.deepEqual(catalogDefs('en').filter(def => def.interface === 'usage').map(def => def.label), [
    'Spend today', 'Tokens today', 'Harness spend today', 'Harness tokens today',
  ])
})

test('the location entry is a read-only system item that refreshes hourly', () => {
  const def = catalogDefs('en').find(entry => entry.id === 'sys-location')
  assert.notEqual(def, undefined)
  assert.equal(def.preset, 'system')
  assert.equal(def.interface, 'location')
  assert.deepEqual(def.fields, {})
  assert.equal(def.refresh.intervalSec, 3600)
  assert.equal(def.format.live, undefined)
  assert.equal(catalogDefs('zh-CN').find(entry => entry.id === 'sys-location').label, '位置')
})

test('live entries are the three clock faces', () => {
  const live = catalogDefs('en').filter(def => def.format.live !== undefined)
  assert.deepEqual(live.map(def => [def.id, def.format.live]), [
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

test('built-in ids form a reserved namespace', () => {
  const ids = catalogIds()
  assert.equal(ids.size, EXPECTED.length)
  for (const id of EXPECTED) assert.equal(isReservedId(id), true)
  assert.equal(isReservedId('sys-clock'), true)
  assert.equal(isReservedId('dsh-version'), true)
  assert.equal(isReservedId('my-sys-clock'), false)
  assert.equal(isReservedId('sysclock'), false)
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
    { id: 'sys-clock', label: '当前时间', preset: 'system', interface: 'clock' },
    { id: 'mine', label: '我的', preset: 'system', interface: 'clock' },
  ])
  assert.deepEqual(store.defs.map(def => def.id), ['sys-clock', 'mine'])

  assert.deepEqual(pruneBuiltinCollisions(store), ['sys-clock'])
  assert.deepEqual(store.defs.map(def => def.id), ['mine'])

  const before = readFileSync(join(dir, 'metrics.json'), 'utf8')
  assert.deepEqual(pruneBuiltinCollisions(store), [])
  assert.equal(readFileSync(join(dir, 'metrics.json'), 'utf8'), before, 'a second pass must not write')
})

test('a card that references a pruned seed still resolves against the catalog', () => {
  const dir = mkdtempSync(join(tmpdir(), 'info-card-catalog-card-'))
  const store = new MetricsStore(dir)
  store.seed([{ id: 'sys-clock', label: '当前时间', preset: 'system', interface: 'clock' }])
  pruneBuiltinCollisions(store)
  assert.equal(store.defs.length, 0)

  const defs = mergedDefs(store, 'en')
  const presetsById = new Map(createPresets().map(preset => [preset.id, preset]))
  const snapshot = new Scheduler().snapshot(defs, presetsById)
  const clock = snapshot.metrics.find(metric => metric.id === 'sys-clock')
  assert.notEqual(clock, undefined)
  assert.equal(clock.preset, 'system')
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
  assert.equal(store.defs[0].interface, 'balance')
  assert.equal(store.defs[1].preset, 'system')

  const before = readFileSync(join(dir, 'metrics.json'), 'utf8')
  assert.deepEqual(mergeDeepseekPlatform(store), [])
  assert.equal(readFileSync(join(dir, 'metrics.json'), 'utf8'), before, 'a second pass must not write')

  const presetsById = new Map(createPresets().map(preset => [preset.id, preset]))
  const snapshot = new Scheduler().snapshot(mergedDefs(store, 'en'), presetsById)
  const balance = snapshot.metrics.find(metric => metric.id === 'ds-balance')
  assert.notEqual(balance, undefined)
  assert.notEqual(balance.error?.code, 'unknown-preset', 'the migrated preset resolves')
})
