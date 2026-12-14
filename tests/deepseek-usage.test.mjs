import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  aggregateCost,
  aggregateTokens,
  alignTimezone,
  parseUsageEnvelope,
  seriesMatches,
  usageWindow,
} from '../src/host/core/deepseek-usage.ts'

const here = dirname(fileURLToPath(import.meta.url))
const fixture = name => JSON.parse(readFileSync(join(here, 'fixtures', 'deepseek-usage', name), 'utf8')).data.biz_data

const amount = fixture('amount-today.json')
const cost = fixture('cost-today.json')
const NORMAL_KEY = '11111111-1111-4111-8111-111111111111'

test('the today window is local midnight through the next local midnight', () => {
  const now = Date.UTC(2026, 11, 14, 7, 13, 0) // 2026-12-14 15:13 +08:00
  assert.deepEqual(usageWindow(now, 28_800, 'today'), { start: 1_797_177_600, end: 1_797_264_000, tz: 28_800 })
})

test('the month window is month-to-date, ending at the end of today', () => {
  const now = Date.UTC(2026, 11, 14, 7, 13, 0)
  assert.deepEqual(usageWindow(now, 28_800, 'month'), { start: 1_796_054_400, end: 1_797_264_000, tz: 28_800 })
})

test('a half-hour offset shifts the window and asks for a whole-hour tz', () => {
  assert.deepEqual(alignTimezone(19_800), { tz: 18_000, shift: 1_800 })
  assert.deepEqual(alignTimezone(-12_600), { tz: -14_400, shift: 1_800 })
  assert.deepEqual(alignTimezone(28_800), { tz: 28_800, shift: 0 })
  const now = Date.UTC(2026, 11, 14, 7, 13, 0)
  const window = usageWindow(now, 19_800, 'today')
  assert.equal(window.tz, 18_000)
  assert.equal(window.end - window.start, 86_400)
  assert.equal(window.start % 3600, 0, 'the whole-hour tz keeps the start on an hour boundary')
})

test('the fixture aggregates all three scopes', () => {
  assert.equal(aggregateTokens(amount, 'account').value, 60_019_176)
  assert.equal(aggregateTokens(amount, 'dsh').value, 1_635_999)
  assert.equal(aggregateTokens(amount, 'key', NORMAL_KEY).value, 58_383_177)

  const account = aggregateCost(cost, 'account')
  assert.equal(account.currency, 'CNY')
  assert.ok(Math.abs(account.value - 3.8744320400000003) < 1e-9)
  assert.ok(Math.abs(aggregateCost(cost, 'dsh').value - 0.33845264) < 1e-9)
  assert.ok(Math.abs(aggregateCost(cost, 'key', NORMAL_KEY).value - 3.5359794000000004) < 1e-9)
  assert.equal(aggregateCost(cost, 'account').matched, 3, 'two key series plus the tool-search series')
})

test('the account scope includes the Harness key and is never a sum of the two', () => {
  const account = aggregateTokens(amount, 'account').value
  const harness = aggregateTokens(amount, 'dsh').value
  assert.equal(account, aggregateTokens(amount, 'key', NORMAL_KEY).value + harness)
  assert.ok(account > harness)
})

test('an empty or missing series sums to zero without inventing data', () => {
  assert.deepEqual(aggregateTokens({}, 'account'), { value: 0, matched: 0 })
  assert.deepEqual(aggregateTokens({ series: [] }, 'dsh'), { value: 0, matched: 0 })
  assert.deepEqual(aggregateCost({}, 'account'), { value: 0, currency: 'CNY', matched: 0 })
  assert.equal(seriesMatches({ api_key: { key_type: 'NORMAL' } }, 'dsh'), false)
})

test('a 40003 token failure is an unconfigured signal, not zero', () => {
  const parsed = parseUsageEnvelope({ code: 40_003, msg: 'Authorization Failed', data: null })
  assert.equal(parsed.error.code, 'token-invalid')
  assert.equal(parseUsageEnvelope({ code: 40_002, msg: 'Missing Token' }).error.code, 'not-signed-in')
  assert.equal(parseUsageEnvelope({ code: 0, data: { biz_code: 1, biz_msg: 'INVALID_PARAM', biz_data: null } }).error.code, 'invalid-window')
  const ok = parseUsageEnvelope({ code: 0, data: { biz_code: 0, biz_msg: '', biz_data: amount } })
  assert.equal(ok.data, amount)
})
