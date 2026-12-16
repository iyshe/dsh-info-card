import test from 'node:test'
import assert from 'node:assert/strict'
import { Scheduler } from '../src/host/scheduler.ts'

function metricOf(def) {
  return {
    id: def.id,
    label: def.label,
    platform: def.platform,
    display: { type: 'text' },
    status: 'ok',
    value: 'v',
    fetchedAt: Date.now(),
  }
}

function runtimeFor(id, log) {
  return {
    id,
    label: id,
    builtin: false,
    params: [],
    sourceKey: def => def.sourceKey ?? 'default',
    read: async defs => {
      log.push(defs.map(def => def.id))
      const map = new Map()
      for (const def of defs) map.set(def.id, metricOf(def))
      return map
    },
  }
}

function defOf(id, patch = {}) {
  return {
    id,
    label: id,
    platform: 'p',
    sourceKey: 'group',
    display: { type: 'text' },
    ...patch,
  }
}

test('definitions with the same source key share one read', async () => {
  const log = []
  const runtime = runtimeFor('p', log)
  const byId = new Map([['p', runtime]])
  const defs = [defOf('a'), defOf('b')]
  const scheduler = new Scheduler()
  const result = await scheduler.refresh(defs, byId, {})
  assert.equal(log.length, 1)
  assert.deepEqual(log[0], ['a', 'b'])
  assert.equal(result.metrics.every(metric => metric.status === 'ok'), true)
})

test('live definitions are synthesized in snapshots and never fetched', async () => {
  const log = []
  const runtime = runtimeFor('p', log)
  const byId = new Map([['p', runtime]])
  const defs = [defOf('clock', { live: 'time', display: { type: 'text' } })]
  const scheduler = new Scheduler()
  const result = await scheduler.refresh(defs, byId, {})
  assert.equal(log.length, 0)
  assert.equal(result.metrics.length, 1)
  assert.equal(result.metrics[0].status, 'ok')
  assert.equal(result.metrics[0].live, 'time')
  const snapshot = scheduler.snapshot(defs, byId)
  assert.equal(snapshot.metrics[0].live, 'time')
  assert.equal(snapshot.metrics[0].status, 'ok')
})

test('the group interval is the fastest interval in the group', async () => {
  const log = []
  const runtime = runtimeFor('p', log)
  const byId = new Map([['p', runtime]])
  let clock = 1_000_000
  const scheduler = new Scheduler({ now: () => clock })
  const defs = [defOf('a', { refresh: { intervalSec: 60 } }), defOf('b', { refresh: { intervalSec: 3600 } })]
  await scheduler.refresh(defs, byId, {})
  assert.equal(scheduler.nextDueAt(defs, byId), clock + 60_000)
  clock += 60_000
  await scheduler.refresh(defs, byId, {})
  assert.equal(log.length, 2)
})

test('a five-second built-in group is due after five seconds without pulling slower groups early', async () => {
  const log = []
  const runtime = runtimeFor('p', log)
  const byId = new Map([['p', runtime]])
  let clock = 1_000_000
  const scheduler = new Scheduler({ now: () => clock })
  const defs = [
    defOf('usage', { sourceKey: 'usage', refresh: { intervalSec: 5 }, locked: true }),
    defOf('slow', { sourceKey: 'slow', refresh: { intervalSec: 60 }, locked: true }),
  ]
  await scheduler.refresh(defs, byId, {})
  assert.equal(scheduler.nextDueAt(defs, byId), clock + 5_000)
  const initialReads = log.length
  clock += 5_000
  await scheduler.refresh(defs, byId, {})
  assert.equal(log.length, initialReads + 1, 'only the due fast group is read')
  assert.deepEqual(log.at(-1), ['usage'])
})

test('force bypasses the interval and a scoped refresh only reads targets', async () => {
  const log = []
  const runtime = runtimeFor('p', log)
  const byId = new Map([['p', runtime]])
  const defs = [defOf('a', { key: 'a' }), defOf('b', { sourceKey: 'other' })]
  const scheduler = new Scheduler()
  await scheduler.refresh(defs, byId, {})
  const scoped = await scheduler.refresh(defs, byId, {}, { only: new Set(['a']), force: true })
  assert.equal(scoped.metrics.length, 2, 'the snapshot still carries every definition')
  assert.deepEqual(log.at(-1), ['a'])
  await scheduler.refresh(defs, byId, {}, { force: true })
  assert.equal(log.length, 5, 'the forced pass reads both groups again')
})

test('a failing source reports an error metric', async () => {
  const runtime = {
    ...runtimeFor('p', []),
    read: async () => {
      throw Object.assign(new Error('boom'), { code: 'source-boom' })
    },
  }
  const byId = new Map([['p', runtime]])
  const scheduler = new Scheduler()
  const result = await scheduler.refresh([defOf('a')], byId, {})
  const metric = result.metrics.find(entry => entry.id === 'a')
  assert.equal(metric.status, 'error')
  assert.equal(metric.error.code, 'source-boom')
})

test('an unknown platform yields an error metric and no source', () => {
  const scheduler = new Scheduler()
  const result = scheduler.snapshot([defOf('a', { platform: 'nope' })], new Map())
  assert.equal(result.metrics[0].status, 'error')
  assert.equal(result.metrics[0].error.code, 'unknown-platform')
  assert.equal(result.sources.length, 0)
})

test('an unnamed definition falls back to the default interval', async () => {
  let clock = 5_000_000
  const scheduler = new Scheduler({ now: () => clock })
  const byId = new Map([['p', runtimeFor('p', [])]])
  const defs = [defOf('a')]
  await scheduler.refresh(defs, byId, {})
  assert.equal(scheduler.nextDueAt(defs, byId), clock + 300_000)
})
