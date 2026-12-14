import test from 'node:test'
import assert from 'node:assert/strict'
import { Scheduler } from '../src/host/scheduler.ts'

function def(id, extra = {}) {
  return { id, label: id, preset: 'p', format: { kind: 'text' }, display: { type: 'text' }, ...extra }
}

function harness({ textOf, sourceKey, failOf, now = 1000 } = {}) {
  let current = now
  const state = { calls: [], reads: [] }
  const preset = {
    id: 'p',
    interfaces: [],
    sourceKey: sourceKey ?? (entry => `k:${entry.id}:${typeof entry.fields?.city === 'string' ? entry.fields.city : ''}`),
    async read(list) {
      state.calls.push(list.map(entry => entry.id))
      state.reads.push(list.map(entry => ({ id: entry.id, fields: { ...entry.fields } })))
      if (list.some(entry => failOf?.(entry))) {
        throw Object.assign(new Error('boom'), { code: 'boom' })
      }
      const map = new Map()
      for (const entry of list) {
        const text = textOf ? textOf(entry) : `${entry.id}:${typeof entry.fields?.city === 'string' ? entry.fields.city : ''}`
        map.set(entry.id, { id: entry.id, status: 'ok', kind: 'text', text, fetchedAt: current })
      }
      return map
    },
  }
  const scheduler = new Scheduler({ now: () => current, backoffMs: [60_000, 120_000] })
  return {
    state,
    preset,
    scheduler,
    presets: new Map([['p', preset]]),
    advance(ms) { current += ms },
    now() { return current },
  }
}

test('donor is fetched before its consumer and the consumer borrows the donor text', async () => {
  const run = harness({ textOf: entry => entry.id === 'loc' ? 'Beijing' : `weather-${entry.fields.city}` })
  const defs = [
    def('loc', { refresh: { intervalSec: 30 } }),
    def('w', { fields: { city: { ref: 'loc' } }, refresh: { intervalSec: 300 } }),
  ]
  const result = await run.scheduler.refresh(defs, run.presets, {}, {})
  assert.deepEqual(run.state.calls, [['loc'], ['w']], 'level 0 first, then level 1')
  assert.equal(run.state.reads[1][0].fields.city, 'Beijing')
  assert.equal(result.metrics.find(metric => metric.id === 'w').text, 'weather-Beijing')
})

test('a chain is resolved and fetched level by level', async () => {
  const run = harness({ textOf: entry => `${entry.id}-text` })
  const defs = [
    def('c'),
    def('b', { fields: { city: { ref: 'c' } } }),
    def('a', { fields: { city: { ref: 'b' } } }),
  ]
  await run.scheduler.refresh(defs, run.presets, {}, {})
  assert.deepEqual(run.state.calls, [['c'], ['b'], ['a']])
  assert.equal(run.state.reads[1][0].fields.city, 'c-text')
  assert.equal(run.state.reads[2][0].fields.city, 'b-text', 'the donor text is borrowed, not its fields')
})

test('a donor change reaches the consumer in the same refresh pass', async () => {
  let city = 'Beijing'
  const run = harness({
    textOf: entry => entry.id === 'loc' ? city : `weather-${entry.fields.city}`,
    sourceKey: entry => entry.id === 'loc' ? 'loc' : `city:${entry.fields.city}`,
  })
  const defs = [
    def('loc', { refresh: { intervalSec: 30 } }),
    def('w', { fields: { city: { ref: 'loc' } }, refresh: { intervalSec: 300 } }),
  ]
  await run.scheduler.refresh(defs, run.presets, {}, {})
  assert.equal(run.state.calls.length, 2)

  run.advance(31_000)
  city = 'Shanghai'
  await run.scheduler.refresh(defs, run.presets, {}, {})
  assert.equal(run.state.calls.length, 4, 'the donor and the re-resolved consumer both fetch')
  assert.deepEqual(run.state.calls[2], ['loc'])
  assert.deepEqual(run.state.calls[3], ['w'])
  const updated = run.scheduler.snapshot(defs, run.presets)
  assert.equal(updated.metrics.find(metric => metric.id === 'w').text, 'weather-Shanghai')
})

test('a failed refetch keeps the last good consumer reading', async () => {
  let city = 'Beijing'
  let failWeather = false
  const run = harness({
    textOf: entry => entry.id === 'loc' ? city : `weather-${entry.fields.city}`,
    sourceKey: entry => entry.id === 'loc' ? 'loc' : `city:${entry.fields.city}`,
    failOf: entry => entry.id === 'w' && failWeather,
  })
  const defs = [
    def('loc', { refresh: { intervalSec: 30 } }),
    def('w', { fields: { city: { ref: 'loc' } }, refresh: { intervalSec: 300 } }),
  ]
  await run.scheduler.refresh(defs, run.presets, {}, {})

  run.advance(31_000)
  city = 'Shanghai'
  failWeather = true
  await run.scheduler.refresh(defs, run.presets, {}, {})
  const held = run.scheduler.snapshot(defs, run.presets)
  const weather = held.metrics.find(metric => metric.id === 'w')
  assert.equal(weather.status, 'ok', 'the last good metric is shown instead of loading')
  assert.equal(weather.text, 'weather-Beijing')
  assert.equal(weather.stale, true)

  failWeather = false
  run.advance(300_000)
  await run.scheduler.refresh(defs, run.presets, {}, {})
  const recovered = run.scheduler.snapshot(defs, run.presets)
  assert.equal(recovered.metrics.find(metric => metric.id === 'w').text, 'weather-Shanghai')
})

test('blocked consumers never fetch and report missing-input', async () => {
  const run = harness()
  const defs = [def('w', { fields: { city: { ref: 'gone' } } })]
  const before = run.scheduler.snapshot(defs, run.presets)
  const blocked = before.metrics.find(metric => metric.id === 'w')
  assert.equal(blocked.status, 'unconfigured')
  assert.equal(blocked.reason, 'missing-input')
  assert.deepEqual(blocked.missing, ['gone'])

  const after = await run.scheduler.refresh(defs, run.presets, {}, {})
  assert.deepEqual(run.state.calls, [], 'a blocked definition never reaches the adapter')
  assert.equal(after.metrics.find(metric => metric.id === 'w').status, 'unconfigured')
  assert.equal(run.scheduler.nextDueAt(defs, run.presets), run.now() + 60_000, 'a deleted target does not wake the client')
})

test('deleting a donor blocks the consumer even though its old metric is cached', async () => {
  const run = harness({ textOf: entry => entry.id === 'loc' ? 'Beijing' : `weather-${entry.fields.city}` })
  const withDonor = [def('loc'), def('w', { fields: { city: { ref: 'loc' } } })]
  await run.scheduler.refresh(withDonor, run.presets, {}, {})
  assert.equal(run.state.calls.length, 2)

  const withoutDonor = [def('w', { fields: { city: { ref: 'loc' } } })]
  const result = await run.scheduler.refresh(withoutDonor, run.presets, {}, {})
  assert.equal(run.state.calls.length, 2, 'the consumer must not fall back to the deleted donor cache')
  const metric = result.metrics.find(entry => entry.id === 'w')
  assert.equal(metric.status, 'unconfigured')
  assert.deepEqual(metric.missing, ['loc'])
})

test('a reference and a literal with the same city share one request', async () => {
  const run = harness({
    textOf: entry => entry.id === 'loc' ? 'Shanghai' : `${entry.id}-${entry.fields.city}`,
    sourceKey: entry => entry.id === 'loc' ? 'loc' : `city:${entry.fields.city}`,
  })
  const defs = [
    def('loc', { refresh: { intervalSec: 300 } }),
    def('w1', { fields: { city: { ref: 'loc' } } }),
    def('w2', { fields: { city: 'Shanghai' } }),
  ]
  await run.scheduler.refresh(defs, run.presets, {}, {})
  assert.deepEqual(run.state.calls, [['loc'], ['w1', 'w2']])
})

test('blocked consumers park on the donor retry, not on now', async () => {
  const run = harness({ failOf: entry => entry.id === 'loc' })
  const defs = [
    def('loc', { refresh: { intervalSec: 30 } }),
    def('w', { fields: { city: { ref: 'loc' } } }),
  ]
  const result = await run.scheduler.refresh(defs, run.presets, {}, {})
  const donor = result.metrics.find(metric => metric.id === 'loc')
  assert.equal(donor.status, 'error')
  const consumer = result.metrics.find(metric => metric.id === 'w')
  assert.equal(consumer.status, 'unconfigured')
  assert.equal(run.scheduler.nextDueAt(defs, run.presets), run.now() + 60_000, 'the donor backoff holds')
})

test('a reference cycle fetches nothing and parks a minute away', async () => {
  const run = harness()
  const defs = [
    def('a', { fields: { city: { ref: 'b' } } }),
    def('b', { fields: { city: { ref: 'a' } } }),
  ]
  const result = await run.scheduler.refresh(defs, run.presets, {}, {})
  assert.deepEqual(run.state.calls, [])
  for (const metric of result.metrics) {
    assert.equal(metric.status, 'unconfigured')
    assert.equal(metric.reason, 'reference-cycle')
  }
  assert.equal(run.scheduler.nextDueAt(defs, run.presets), run.now() + 60_000)
})

test('a forced pass fetches each group only once', async () => {
  const run = harness({ textOf: entry => entry.id === 'loc' ? 'Shanghai' : `weather-${entry.fields.city}` })
  const defs = [
    def('loc', { refresh: { intervalSec: 30 } }),
    def('w', { fields: { city: { ref: 'loc' } }, refresh: { intervalSec: 300 } }),
  ]
  await run.scheduler.refresh(defs, run.presets, {}, {})
  run.state.calls = []
  await run.scheduler.refresh(defs, run.presets, {}, { force: true })
  assert.deepEqual(run.state.calls, [['loc'], ['w']])
})
