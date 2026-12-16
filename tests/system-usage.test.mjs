import test from 'node:test'
import assert from 'node:assert/strict'
import { createSystemUsageSampler } from '../src/host/core/functions.host.ts'
import { functionCatalog } from '../src/host/presets/index.ts'

function clockAt(start) {
  let time = start
  return {
    now: () => time,
    advance: ms => { time += ms },
  }
}

test('memory usage is the used fraction of total system memory', () => {
  const sampler = createSystemUsageSampler({
    readMemory: () => ({ total: 8000, free: 2000 }),
  })
  assert.equal(sampler.memory(), 0.75)
  const full = createSystemUsageSampler({
    readMemory: () => ({ total: 8000, free: 0 }),
  })
  assert.equal(full.memory(), 1)
  const empty = createSystemUsageSampler({
    readMemory: () => ({ total: 8000, free: 8000 }),
  })
  assert.equal(empty.memory(), 0)
})

test('memory usage rejects an invalid total instead of returning zero', () => {
  for (const facts of [{ total: 0, free: 0 }, { total: Number.NaN, free: 0 }, { total: 100, free: -1 }]) {
    const sampler = createSystemUsageSampler({ readMemory: () => facts })
    assert.throws(() => sampler.memory(), error => error.code === 'memory-unavailable')
  }
})

test('cpu usage takes a short first window and then reuses the interval between reads', async () => {
  const clock = clockAt(1000)
  const readings = [
    { idle: 100, total: 200 },
    { idle: 140, total: 300 },
    { idle: 240, total: 600 },
    { idle: 240, total: 600 },
    { idle: 260, total: 700 },
  ]
  let index = 0
  const waits = []
  const sampler = createSystemUsageSampler({
    readCpuTimes: () => {
      assert.ok(index < readings.length, 'the sampler should not read more counters than the test provides')
      return readings[index++]
    },
    now: clock.now,
    wait: async ms => {
      waits.push(ms)
      clock.advance(ms)
    },
    sampleWindowMs: 200,
  })
  const first = await sampler.cpu()
  assert.ok(Math.abs(first - 0.6) < 1e-12, 'the first call is a short 200ms sample')
  assert.deepEqual(waits, [200])
  assert.equal(clock.now(), 1200)

  clock.advance(5000)
  const steady = await sampler.cpu()
  assert.ok(Math.abs(steady - (2 / 3)) < 1e-12, 'a normal interval uses the previous counters')
  assert.deepEqual(waits, [200], 'the steady state does not wait for another short sample')

  clock.advance(100)
  const shortAgain = await sampler.cpu()
  assert.ok(Math.abs(shortAgain - 0.8) < 1e-12)
  assert.deepEqual(waits, [200, 200], 'an abnormally short interval takes a fresh short sample')
})

test('cpu usage takes a fresh sample after a long gap', async () => {
  const clock = clockAt(0)
  const readings = [
    { idle: 0, total: 100 },
    { idle: 20, total: 200 },
    { idle: 20, total: 200 },
    { idle: 30, total: 300 },
  ]
  let index = 0
  const waits = []
  const sampler = createSystemUsageSampler({
    readCpuTimes: () => readings[index++],
    now: clock.now,
    wait: async ms => {
      waits.push(ms)
      clock.advance(ms)
    },
  })
  assert.ok(Math.abs(await sampler.cpu() - 0.8) < 1e-12)
  clock.advance(61_000)
  assert.ok(Math.abs(await sampler.cpu() - 0.9) < 1e-12)
  assert.deepEqual(waits, [200, 200])
})

test('cpu usage rejects unavailable or non-advancing counters instead of returning zero', async () => {
  const unavailable = createSystemUsageSampler({
    readCpuTimes: () => {
      const error = new Error('no CPU counters')
      error.code = 'cpu-unavailable'
      throw error
    },
  })
  await assert.rejects(unavailable.cpu(), error => error.code === 'cpu-unavailable')

  const frozen = createSystemUsageSampler({
    readCpuTimes: () => ({ idle: 0, total: 0 }),
    wait: async () => {},
  })
  await assert.rejects(frozen.cpu(), error => error.code === 'cpu-sample-unavailable')
})

test('the system usage host function stays internal to ctx.system', () => {
  assert.equal(functionCatalog('en').some(entry => entry.id === 'systemUsage'), false)
})
