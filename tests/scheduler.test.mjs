import test from 'node:test'
import assert from 'node:assert/strict'
import { Scheduler } from '../src/host/scheduler.ts'

function defs(intervals = [60, 3600]) {
  const shape = { label: 'x', preset: 'p', format: { kind: 'text' }, display: { type: 'text' } }
  return intervals.map((seconds, index) => ({ id: `d${index}`, ...shape, refresh: { intervalSec: seconds } }))
}

function makePreset(getNow, sourceKey = () => 'shared') {
  const state = { calls: 0, fail: false }
  return {
    state,
    preset: {
      id: 'p',
      interfaces: [],
      sourceKey,
      async read(list) {
        state.calls += 1
        if (state.fail) throw Object.assign(new Error('boom'), { code: 'boom' })
        const at = getNow()
        return new Map(list.map(def => [def.id, { id: def.id, status: 'ok', text: 'ok', fetchedAt: at }]))
      },
    },
  }
}

test('shared sources fetch at the fastest interval and update every item', async () => {
  let now = 1000
  const harness = makePreset(() => now)
  const scheduler = new Scheduler({ now: () => now, backoffMs: [60_000, 120_000] })
  const map = new Map([['p', harness.preset]])
  const first = await scheduler.refresh(defs(), map, {}, {})
  assert.equal(harness.state.calls, 1)
  assert.equal(first.metrics.length, 2)
  assert.ok(first.metrics.every(metric => metric.status === 'ok'))
  assert.equal(scheduler.nextDueAt(defs(), map), 1000 + 60_000)

  now += 30_000
  await scheduler.refresh(defs(), map, {}, {})
  assert.equal(harness.state.calls, 1, 'the slow item does not stretch the fast interval')

  now += 31_000
  await scheduler.refresh(defs(), map, {}, {})
  assert.equal(harness.state.calls, 2)
  const snapshot = scheduler.snapshot(defs(), map)
  assert.ok(snapshot.metrics.every(metric => metric.fetchedAt === now), 'both items refresh together')

  await scheduler.refresh(defs(), map, {}, { force: true })
  assert.equal(harness.state.calls, 3)
})

test('different source keys fetch independently', async () => {
  let now = 1000
  const harness = makePreset(() => now, def => def.id)
  const scheduler = new Scheduler({ now: () => now })
  const map = new Map([['p', harness.preset]])
  await scheduler.refresh(defs(), map, {}, {})
  assert.equal(harness.state.calls, 2)
  now += 30_000
  await scheduler.refresh(defs(), map, {}, {})
  assert.equal(harness.state.calls, 2)
  now += 31_000
  await scheduler.refresh(defs(), map, {}, {})
  assert.equal(harness.state.calls, 3, 'each group is due on its own interval')
})

test('a failure keeps the cached value stale and applies backoff', async () => {
  let now = 1000
  const harness = makePreset(() => now)
  const scheduler = new Scheduler({ now: () => now, backoffMs: [60_000, 120_000] })
  const map = new Map([['p', harness.preset]])
  await scheduler.refresh(defs([60]), map, {}, {})
  assert.equal(harness.state.calls, 1)
  harness.state.fail = true
  now += 120_000
  await scheduler.refresh(defs([60]), map, {}, { force: true })
  assert.equal(harness.state.calls, 2)
  const failed = scheduler.snapshot(defs([60]), map)
  assert.ok(failed.metrics.every(metric => metric.stale === true))
  assert.equal(failed.sources[0].status, 'stale')
  now += 30_000
  await scheduler.refresh(defs([60]), map, {}, {})
  assert.equal(harness.state.calls, 2, 'backoff holds even when the interval elapsed')
  harness.state.fail = false
  now += 31_000
  await scheduler.refresh(defs([60]), map, {}, {})
  assert.equal(harness.state.calls, 3)
  assert.equal(scheduler.nextDueAt(defs([60]), map), now + 60_000)
})

test('without a cache a failure reports an error metric', async () => {
  let now = 1000
  const harness = makePreset(() => now)
  harness.state.fail = true
  const scheduler = new Scheduler({ now: () => now })
  const map = new Map([['p', harness.preset]])
  const result = await scheduler.refresh(defs(), map, {}, {})
  assert.ok(result.metrics.every(metric => metric.status === 'error'))
  assert.equal(result.sources[0].status, 'error')
  assert.equal(scheduler.nextDueAt(defs(), map), now + 60_000, 'first retry follows the default backoff')
})

test('a definition without a refresh interval falls back to five minutes', async () => {
  let now = 5000
  const harness = makePreset(() => now)
  const scheduler = new Scheduler({ now: () => now })
  const map = new Map([['p', harness.preset]])
  const plain = [{ id: 'a', label: 'a', preset: 'p', format: { kind: 'text' }, display: { type: 'text' } }]
  await scheduler.refresh(plain, map, {}, {})
  assert.equal(scheduler.nextDueAt(plain, map), now + 300_000)
})

test('a scoped refresh fetches only its targets and still returns the full snapshot', async () => {
  let now = 1000
  const harness = makePreset(() => now, def => def.id)
  const scheduler = new Scheduler({ now: () => now, backoffMs: [60_000] })
  const map = new Map([['p', harness.preset]])
  const all = defs()
  await scheduler.refresh(all, map, {}, {})
  assert.equal(harness.state.calls, 2)
  const before = scheduler.snapshot(all, map).metrics.find(metric => metric.id === 'd0')

  now += 1000
  const scoped = await scheduler.refresh(all, map, {}, { force: true, only: new Set(['d1']) })
  assert.equal(harness.state.calls, 3, 'only the requested group is fetched')
  assert.equal(scoped.metrics.length, 2, 'the snapshot still covers every item')
  assert.equal(scoped.metrics.find(metric => metric.id === 'd0').fetchedAt, before.fetchedAt, 'the untouched item keeps its timestamp')
  assert.equal(scoped.metrics.find(metric => metric.id === 'd1').fetchedAt, now)
})

test('a scope that matches nothing returns a snapshot without fetching', async () => {
  let now = 1000
  const harness = makePreset(() => now, def => def.id)
  const scheduler = new Scheduler({ now: () => now })
  const map = new Map([['p', harness.preset]])
  const all = defs()
  await scheduler.refresh(all, map, {}, {})
  assert.equal(harness.state.calls, 2)
  now += 1000
  const scoped = await scheduler.refresh(all, map, {}, { only: new Set(['ghost']) })
  assert.equal(harness.state.calls, 2)
  assert.equal(scoped.metrics.length, 2)
})

test('no resolvable source parks the next attempt a minute away', () => {
  const scheduler = new Scheduler({ now: () => 5000 })
  const unknown = [{ id: 'x', label: 'x', preset: 'gone', format: { kind: 'text' }, display: { type: 'text' } }]
  assert.equal(scheduler.nextDueAt(unknown, new Map()), 65_000)
})
