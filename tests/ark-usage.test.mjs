import test from 'node:test'
import assert from 'node:assert/strict'
import { arkPercent, arkResetAt, classifyArkError, parseArkUsage } from '../src/host/core/ark-usage.ts'

test('a Coding Plan reply maps the three windows', () => {
  const parsed = parseArkUsage({
    ResponseMetadata: { RequestId: 'r1' },
    Result: {
      Status: 'ok',
      QuotaUsage: [
        { Level: 'session', Percent: 10.5, ResetTimestamp: 1758100000 },
        { Level: 'weekly', Percent: 20.25, ResetTimestamp: 1758200000 },
        { Level: 'monthly', Percent: 30.75, ResetTimestamp: 1758300000 },
        { Level: 'daily', Percent: 1 },
      ],
    },
  })
  assert.equal(parsed.error, undefined)
  assert.deepEqual(parsed.windows.map(window => window.level), ['session', 'weekly', 'monthly'])
  assert.deepEqual(parsed.windows[0], { level: 'session', percent: 10.5, resetsAt: 1_758_100_000_000 })
  assert.deepEqual(parsed.windows[2], { level: 'monthly', percent: 30.75, resetsAt: 1_758_300_000_000 })
})

test('string percentages and millisecond resets normalize', () => {
  const parsed = parseArkUsage({
    Result: { QuotaUsage: [{ Level: 'weekly', Percent: '30.75', ResetTimestamp: 1758200000000 }] },
  })
  assert.deepEqual(parsed.windows, [{ level: 'weekly', percent: 30.75, resetsAt: 1_758_200_000_000 }])
})

test('a successful reply without a plan has no windows and no error', () => {
  assert.deepEqual(parseArkUsage({ ResponseMetadata: { RequestId: 'r' }, Result: { QuotaUsage: [] } }), { windows: [] })
  assert.deepEqual(parseArkUsage({ Result: {} }), { windows: [] })
})

test('unknown levels and unusable percentages are dropped, not zeroed', () => {
  const parsed = parseArkUsage({
    Result: { QuotaUsage: [{ Level: 'session', Percent: 'nope' }, { Level: 'hourly', Percent: 4 }, null] },
  })
  assert.deepEqual(parsed.windows, [])
})

test('access and signature failures classify into stable codes', () => {
  const denied = parseArkUsage({ ResponseMetadata: { Error: { Code: 'AccessDenied', Message: 'no permission' } } })
  assert.deepEqual(denied, { windows: [], error: { code: 'ark-access-denied', message: 'no permission' } })
  const key = parseArkUsage({ ResponseMetadata: { Error: { Code: 'InvalidAccessKey', Message: 'bad key' } } })
  assert.equal(key.error.code, 'ark-invalid-access-key')
  const signature = parseArkUsage({ ResponseMetadata: { Error: { Code: 'SignatureDoesNotMatch', Message: 'mismatch' } } })
  assert.equal(signature.error.code, 'ark-signature')
  assert.equal(classifyArkError('Throttling'), 'ark-rate-limited')
  assert.equal(classifyArkError('SomethingElse'), 'ark-error')
})

test('a malformed reply is an error, never an empty plan', () => {
  assert.equal(parseArkUsage(null).error.code, 'ark-invalid-response')
  assert.equal(parseArkUsage({ Result: { QuotaUsage: 'nope' } }).error.code, 'ark-invalid-response')
  assert.equal(parseArkUsage({ ResponseMetadata: { RequestId: 'r' } }).error.code, 'ark-invalid-response')
})

test('reset timestamps accept seconds, milliseconds and RFC 3339', () => {
  assert.equal(arkResetAt(1758100000), 1_758_100_000_000)
  assert.equal(arkResetAt('1758100000000'), 1_758_100_000_000)
  assert.equal(arkResetAt('2026-10-12T00:00:00Z'), Date.parse('2026-10-12T00:00:00Z'))
  assert.equal(arkResetAt(0), undefined)
  assert.equal(arkResetAt('nope'), undefined)
  assert.equal(arkPercent('12.5'), 12.5)
  assert.equal(arkPercent(''), undefined)
})
