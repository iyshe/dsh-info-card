import test from 'node:test'
import assert from 'node:assert/strict'
import { requestScript } from '../src/host/core/script-request.ts'

function envOf(fetchImpl) {
  return {
    fetchPolicy: { timeoutMs: 2000, maxResponseBytes: 65536, allowHttp: false },
    fetchImpl,
    lookupImpl: async () => [{ address: '93.184.216.34' }],
    processEnv: {},
    requestCache: new Map(),
  }
}

test('ctx.request builds a guarded request and parses JSON', async () => {
  let seen
  const env = envOf(async (url, init) => {
    seen = { url, init }
    return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'content-type': 'application/json' } })
  })
  const result = await requestScript(env, {
    method: 'POST',
    url: 'https://api.test/v1/items',
    headers: { 'X-Demo': 'yes', 'X-Count': 2 },
    query: { region: 'cn', all: true },
    body: { name: 'demo' },
  })
  assert.deepEqual(result, { ok: true })
  assert.equal(seen.url, 'https://api.test/v1/items?region=cn&all=true')
  assert.equal(seen.init.method, 'POST')
  assert.equal(seen.init.headers['x-demo'], 'yes')
  assert.equal(seen.init.headers['x-count'], '2')
  assert.equal(seen.init.headers['content-type'], 'application/json')
  assert.equal(seen.init.body, '{"name":"demo"}')
})

test('identical final requests share one promise and failures are shared too', async () => {
  let calls = 0
  const env = envOf(async () => {
    calls += 1
    return new Response(JSON.stringify({ n: calls }), { status: 200, headers: { 'content-type': 'application/json' } })
  })
  const options = { url: 'https://api.test/v1/shared' }
  const [first, second] = await Promise.all([requestScript(env, options), requestScript(env, options)])
  assert.equal(calls, 1)
  assert.deepEqual(first, { n: 1 })
  assert.deepEqual(second, { n: 1 })

  let failedCalls = 0
  const failingEnv = envOf(async () => {
    failedCalls += 1
    return new Response('nope', { status: 500, headers: { 'content-type': 'text/plain' } })
  })
  const failures = await Promise.allSettled([
    requestScript(failingEnv, { url: 'https://api.test/v1/fail' }),
    requestScript(failingEnv, { url: 'https://api.test/v1/fail' }),
  ])
  assert.equal(failedCalls, 1)
  assert.equal(failures[0].status, 'rejected')
  assert.equal(failures[1].status, 'rejected')
})

test('ctx.request validates options before fetching', async () => {
  let calls = 0
  const env = envOf(async () => {
    calls += 1
    return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } })
  })
  const rejectsWith = (options, code) => assert.rejects(requestScript(env, options), error => error.code === code)
  await rejectsWith({ method: 'PUT', url: 'https://api.test/v1' }, 'invalid-request')
  await rejectsWith({ url: 'not-a-url' }, 'invalid-request')
  await rejectsWith({ url: 'https://api.test/v1', headers: { Bad: { nope: true } } }, 'invalid-request')
  await rejectsWith({ url: 'https://api.test/v1', query: { q: { nope: true } } }, 'invalid-request')
  await rejectsWith({ url: 'https://api.test/v1', body: 'x'.repeat(9000) }, 'invalid-request')
  await rejectsWith({ url: 'https://api.test/v1', sign: { scheme: 'nope', credentials: {} } }, 'invalid-sign')
  await rejectsWith({ url: 'https://api.test/v1', sign: { scheme: 'basic', credentials: { sk: '' } } }, 'missing-credentials')
  assert.equal(calls, 0)
})

test('signers apply to the final request before caching', async () => {
  const seen = []
  const env = envOf(async (_url, init) => {
    seen.push(init.headers)
    return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'content-type': 'application/json' } })
  })
  const options = {
    url: 'https://api.test/v1/signed',
    sign: { scheme: 'basic', credentials: { sk: 'user:pass' } },
  }
  await requestScript(env, options)
  await requestScript(env, options)
  assert.equal(seen.length, 1)
  assert.equal(seen[0].authorization, `Basic ${Buffer.from('user:pass').toString('base64')}`)
})

test('acceptTextJson opts into a text/plain JSON body', async () => {
  let calls = 0
  const env = envOf(async () => {
    calls += 1
    return new Response(JSON.stringify({ ok: 1 }), { status: 200, headers: { 'content-type': 'text/plain' } })
  })
  await assert.rejects(requestScript(env, { url: 'https://api.test/v1/plain' }), error => error.code === 'not-json')
  assert.deepEqual(await requestScript(env, { url: 'https://api.test/v1/plain', acceptTextJson: true }), { ok: 1 })
  assert.equal(calls, 2)
})
