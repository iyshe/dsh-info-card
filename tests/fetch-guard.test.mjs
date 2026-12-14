import test from 'node:test'
import assert from 'node:assert/strict'
import { assertSafeUrl, isPrivateAddress, safeFetchJson } from '../src/host/core/fetch-guard.ts'

const publicLookup = async () => [{ address: '8.8.8.8' }]

function jsonResponse(body, init = {}) {
  return new Response(typeof body === 'string' ? body : JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' },
    ...init,
  })
}

test('private and special addresses are refused', () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '192.168.1.1', '169.254.169.254', '0.0.0.0', '224.0.0.1', '::1', 'fd00::1', 'fe80::1', '::ffff:10.0.0.1']) {
    assert.equal(isPrivateAddress(ip), true, ip)
  }
  for (const ip of ['8.8.8.8', '1.1.1.1', '2001:4860:4860::8888']) {
    assert.equal(isPrivateAddress(ip), false, ip)
  }
})

test('URL policy enforces https and refuses embedded credentials', () => {
  assert.equal(assertSafeUrl('https://example.com/a', false).hostname, 'example.com')
  assert.throws(() => assertSafeUrl('http://example.com/a', false), error => error.code === 'invalid-url')
  assert.equal(assertSafeUrl('http://example.com/a', true).protocol, 'http:')
  assert.throws(() => assertSafeUrl('https://user:pass@example.com/a', false), error => error.code === 'invalid-url')
  assert.throws(() => assertSafeUrl('https://example.com/a#x', false), error => error.code === 'invalid-url')
  assert.throws(() => assertSafeUrl('https://localhost/a', false), error => error.code === 'private-address')
})

test('a successful read returns decoded JSON', async () => {
  const body = await safeFetchJson({
    url: 'https://example.com/api',
    lookupImpl: publicLookup,
    fetchImpl: async () => jsonResponse({ ok: 1 }),
  })
  assert.deepEqual(body, { ok: 1 })
})

test('redirects are refused', async () => {
  await assert.rejects(safeFetchJson({
    url: 'https://example.com/api',
    lookupImpl: publicLookup,
    fetchImpl: async () => new Response(null, { status: 302, headers: { location: 'https://evil.example' } }),
  }), error => error.code === 'redirect')
})

test('non-JSON responses are refused', async () => {
  await assert.rejects(safeFetchJson({
    url: 'https://example.com/api',
    lookupImpl: publicLookup,
    fetchImpl: async () => new Response('hello', { status: 200, headers: { 'content-type': 'text/plain' } }),
  }), error => error.code === 'not-json')
})

test('text/plain JSON is only accepted when the caller opts in', async () => {
  const fetchImpl = async () => new Response('{"ok":1}', { status: 200, headers: { 'content-type': 'text/plain' } })
  const body = await safeFetchJson({
    url: 'https://example.com/api',
    lookupImpl: publicLookup,
    allowTextJson: true,
    fetchImpl,
  })
  assert.deepEqual(body, { ok: 1 })
  await assert.rejects(safeFetchJson({
    url: 'https://example.com/api',
    lookupImpl: publicLookup,
    fetchImpl,
  }), error => error.code === 'not-json')
})

test('HTTP failures are refused', async () => {
  await assert.rejects(safeFetchJson({
    url: 'https://example.com/api',
    lookupImpl: publicLookup,
    fetchImpl: async () => new Response('nope', { status: 500 }),
  }), error => error.code === 'http-error')
})

test('oversized responses are refused', async () => {
  await assert.rejects(safeFetchJson({
    url: 'https://example.com/api',
    maxBytes: 8,
    lookupImpl: publicLookup,
    fetchImpl: async () => jsonResponse({ value: 'x'.repeat(64) }),
  }), error => error.code === 'response-too-large')
})

test('a hung request times out', async () => {
  await assert.rejects(safeFetchJson({
    url: 'https://example.com/api',
    timeoutMs: 20,
    lookupImpl: publicLookup,
    fetchImpl: (url, init) => new Promise((resolve, reject) => {
      init.signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true })
    }),
  }), error => error.code === 'timeout')
})

test('a private literal is refused before any request', async () => {
  let called = false
  await assert.rejects(safeFetchJson({
    url: 'https://127.0.0.1/api',
    allowHttp: true,
    fetchImpl: async () => { called = true; return jsonResponse({}) },
  }), error => error.code === 'private-address')
  assert.equal(called, false)
})

test('a public hostname resolving to a private address is refused', async () => {
  await assert.rejects(safeFetchJson({
    url: 'https://internal.example/api',
    lookupImpl: async () => [{ address: '10.0.0.5' }],
    fetchImpl: async () => jsonResponse({}),
  }), error => error.code === 'private-address')
})
