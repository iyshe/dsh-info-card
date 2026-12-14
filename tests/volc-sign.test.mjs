import test from 'node:test'
import assert from 'node:assert/strict'
import { canonicalQuery, signVolcRequest } from '../src/host/core/volc-sign.ts'

const NOW = new Date('2026-10-09T08:30:15.000Z')

test('the signer matches the Volcengine SDK vectors', () => {
  const cases = [
    ['cn-beijing', 'GetCodingPlanUsage', 'deb80c0cd8bd77768ca40f6d47c7204621c0994428f6ab77e23b76e15dc4c047'],
    ['cn-shanghai', 'GetAFPUsage', '8a241be0996c93de4dfcd9e8b1db37494bf63170804fcaebe8380ff7dca2bb23'],
  ]
  for (const [region, action, signature] of cases) {
    const headers = signVolcRequest({
      ak: 'AKLTexample',
      sk: 'c2VjcmV0LWV4YW1wbGU=',
      region,
      method: 'POST',
      path: '/',
      query: { Action: action, Version: '2024-01-01' },
      body: '{}',
      now: NOW,
    })
    assert.equal(headers['x-date'], '20261009T083015Z')
    assert.equal(headers['x-content-sha256'], '44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a')
    assert.equal(headers['content-type'], 'application/json')
    const expected = `HMAC-SHA256 Credential=AKLTexample/20261009/${region}/ark/request, `
      + `SignedHeaders=content-type;host;x-content-sha256;x-date, Signature=${signature}`
    assert.equal(headers.authorization, expected)
  }
})

test('a time in another zone signs as the same UTC instant', () => {
  const shanghai = new Date('2026-10-09T16:30:15+08:00')
  const headers = signVolcRequest({
    ak: 'a', sk: 'b', region: 'cn-beijing', query: {}, body: '', now: shanghai,
  })
  assert.equal(headers['x-date'], '20261009T083015Z')
})

test('the canonical query sorts keys and escapes values the way the SDK does', () => {
  assert.equal(canonicalQuery({ Version: '2024-01-01', Action: 'GetCodingPlanUsage' }),
    'Action=GetCodingPlanUsage&Version=2024-01-01')
  assert.equal(canonicalQuery([['b', 'x y'], ['a', "!'()*"]]), 'a=%21%27%28%29%2A&b=x%20y')
  assert.equal(canonicalQuery({}), '')
})

test('a bad date is refused instead of silently signing epoch', () => {
  assert.throws(() => signVolcRequest({ ak: 'a', sk: 'b', now: new Date(Number.NaN) }))
})
