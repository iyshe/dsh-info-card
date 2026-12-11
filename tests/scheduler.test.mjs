import test from 'node:test'
import assert from 'node:assert/strict'
import { Scheduler } from '../src/host/scheduler.ts'

function defs() {
  const shape = { label: 'x', preset: 'p', format: { kind: 'text' }, display: { type: 'text' } }
  return [{ id: 'a', ...shape }, { id: 'b', ...shape }]
}

function makePreset(getNow) {
  const state = { calls: 0, fail: false }
  return {
    state,
    preset: {
      id: 'p',
      interfaces: [],
      sourceKey: () => 'shared',
      async read(list) {
        state.calls += 1
        if (state.fail) throw Object.assign(new Error('boom'), { code: 'boom' })
        const at = getNow()
        return new Map(list.map(def => [def.id, { id: def.id, status: 'ok', text: 'ok', fetchedAt: at }]))
      },
    },
  }
}

test('two metrics on one source share a single request and respect the interval', async () => {
  let now = 1000
  const harness = makePreset(() => now)
  const scheduler = new Scheduler({ now: () => now, minIntervalMs: 60_000, backoffMs: [60_000, 120_000] })
  const map = new Map([['p', harness.preset]])
  const first = await scheduler.refresh(defs(), map, {}, {})
  assert.equal(harness.state.calls, 1)
  assert.equal(first.metrics.length, 2)
  assert.ok(first.metrics.every(metric => metric.status === 'ok'))
  now += 10_000
  await scheduler.refresh(defs(), map, {}, {})
  assert.equal(harness.state.calls, 1)
  await scheduler.refresh(defs(), map, {}, { force: true })
  assert.equal(harness.state.calls, 2)
})

test('a failure keeps the cached value stale and applies backoff', async () => {
  let now = 1000
  const harness = makePreset(() => now)
  const scheduler = new Scheduler({ now: () => now, minIntervalMs: 60_000, backoffMs: [60_000, 120_000] })
  const map = new Map([['p', harness.preset]])
  await scheduler.refresh(defs(), map, {}, {})
  assert.equal(harness.state.calls, 1)
  harness.state.fail = true
  now += 120_000
  await scheduler.refresh(defs(), map, {}, { force: true })
  assert.equal(harness.state.calls, 2)
  const failed = scheduler.snapshot(defs(), map)
  assert.ok(failed.metrics.every(metric => metric.stale === true))
  assert.equal(failed.sources[0].status, 'stale')
  now += 30_000
  await scheduler.refresh(defs(), map, {}, {})
  assert.equal(harness.state.calls, 2)
  now += 31_000
  await scheduler.refresh(defs(), map, {}, {})
  assert.equal(harness.state.calls, 3)
})

test('without a cache a failure reports an error metric', async () => {
  let now = 1000
  const harness = makePreset(() => now)
  harness.state.fail = true
  const scheduler = new Scheduler({ now: () => now, minIntervalMs: 60_000 })
  const map = new Map([['p', harness.preset]])
  const result = await scheduler.refresh(defs(), map, {}, {})
  assert.ok(result.metrics.every(metric => metric.status === 'error'))
  assert.equal(result.sources[0].status, 'error')
})