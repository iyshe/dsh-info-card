import test from 'node:test'
import assert from 'node:assert/strict'
import { signVolcV4, signAwsV4, signHmacAuth, signBasic } from '../src/host/core/signers.ts'

const NOW = new Date('2026-10-09T08:30:15.000Z')

function request(overrides = {}) {
  return {
    method: 'POST',
    url: new URL('https://open.volcengineapi.com/?Action=GetCodingPlanUsage&Version=2024-01-01'),
    headers: {},
    body: '{}',
    ...overrides,
  }
}

test('the Volcengine signer matches the SDK vectors', () => {
  const cases = [
    ['cn-beijing', 'GetCodingPlanUsage', 'deb80c0cd8bd77768ca40f6d47c7204621c0994428f6ab77e23b76e15dc4c047'],
    ['cn-shanghai', 'GetAFPUsage', '8a241be0996c93de4dfcd9e8b1db37494bf63170804fcaebe8380ff7dca2bb23'],
  ]
  for (const [region, action, signature] of cases) {
    const headers = signVolcV4(
      request({ url: new URL(`https://open.volcengineapi.com/?Action=${action}&Version=2024-01-01`) }),
      { ak: 'AKLTexample', sk: 'c2VjcmV0LWV4YW1wbGU=' },
      { region, service: 'ark', now: NOW },
    )
    assert.equal(headers['x-date'], '20261009T083015Z')
    assert.equal(headers.authorization, `HMAC-SHA256 Credential=AKLTexample/20261009/${region}/ark/request, SignedHeaders=content-type;host;x-content-sha256;x-date, Signature=${signature}`)
  }
})

test('the AWS signer matches the classic get-vanilla vector', () => {
  const headers = signAwsV4(
    { method: 'GET', url: new URL('https://example.amazonaws.com/'), headers: { Host: 'example.amazonaws.com' }, body: '' },
    { ak: 'AKIDEXAMPLE', sk: 'wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY' },
    { region: 'us-east-1', service: 'service', now: new Date('2015-08-30T12:36:00Z') },
  )
  assert.equal(headers['x-amz-date'], '20150830T123600Z')
  assert.equal(
    headers.authorization,
    'AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE/20150830/us-east-1/service/aws4_request, SignedHeaders=host;x-amz-date, Signature=5fa00fa31553b73ebf1942676e86291e8372ff2a2260956d9b8aae1d763fbf31',
  )
})

test('the HMAC header scheme signs method, path, timestamp and body', () => {
  const headers = signHmacAuth(
    { method: 'POST', url: new URL('https://api.test/v1/items'), headers: {}, body: '{"a":1}' },
    { sk: 'secret' },
    { now: NOW, header: 'X-Signature', prefix: 'v1=' },
  )
  assert.equal(headers['x-timestamp'], String(NOW.getTime()))
  assert.ok(headers['x-signature'].startsWith('v1='))
  assert.equal(headers['x-signature'].length, 'v1='.length + 64)
})

test('Basic auth encodes the stored secret', () => {
  const headers = signBasic({ url: new URL('https://x.test') }, { sk: 'user:pass' })
  assert.equal(headers.authorization, 'Basic dXNlcjpwYXNz')
})

test('a missing secret is refused', () => {
  assert.throws(() => signHmacAuth({ url: new URL('https://x.test') }, {}, {}), error => error.unconfigured === true)
  assert.throws(() => signVolcV4(request(), {}, { region: 'cn', service: 'ark' }), error => error.unconfigured === true)
})
