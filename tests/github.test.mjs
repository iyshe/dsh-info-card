import test from 'node:test'
import assert from 'node:assert/strict'
import { runScript } from '../src/host/core/script-runtime.ts'
import { createScriptHost } from '../src/host/core/script-context.ts'

function jsonResponse(body, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: name => (String(name).toLowerCase() === 'content-type' ? 'application/json' : null) },
    text: async () => JSON.stringify(body),
    body: null,
  }
}

function fixture(fetchImpl) {
  const platform = { id: 'system', label: 'System', builtin: true, params: [] }
  const env = {
    processEnv: {},
    fetchPolicy: { timeoutMs: 5000, maxResponseBytes: 65536, allowHttp: false },
    fetchImpl,
    lookupImpl: async () => [{ address: '93.184.216.34' }],
    fnCache: new Map(),
    requestCache: new Map(),
    runtimesById: new Map([[platform.id, platform]]),
  }
  const host = createScriptHost({
    env,
    platform,
    resolver: { resolve: async () => undefined },
    owner: 'github-test',
  })
  return { env, host }
}

function call(host, method, repo) {
  return runScript({
    source: `async function (ctx) { return await ctx.integration.github.${method}(${JSON.stringify(repo)}) }`,
    kind: 'value',
    host,
  })
}

test('github helpers return the three repository counts from the response fields', async () => {
  const body = { stargazers_count: 1, watchers_count: 7, forks_count: 2, subscribers_count: 0 }
  for (const [method, expected] of [['stars', 1], ['watchers', 7], ['forks', 2]]) {
    const { host } = fixture(async () => jsonResponse(body))
    assert.equal(await call(host, method, '/iyshe/yuyue-release'), expected)
  }
})

test('github helpers accept owner/repo with or without a leading slash and send GitHub headers', async () => {
  for (const repo of ['iyshe/yuyue-release', '/iyshe/yuyue-release', 'my-org/my_repo.js']) {
    const requests = []
    const { host } = fixture(async (url, init) => {
      requests.push({ url, init })
      return jsonResponse({ stargazers_count: 1, watchers_count: 1, forks_count: 0 })
    })
    const value = await call(host, 'stars', repo)
    assert.equal(value, 1)
    assert.equal(requests.length, 1)
    const expectedPath = repo.startsWith('/') ? repo.slice(1) : repo
    assert.equal(requests[0].url, `https://api.github.com/repos/${expectedPath}`)
    assert.equal(requests[0].init.method, 'GET')
    assert.equal(requests[0].init.headers.accept, 'application/vnd.github+json')
    assert.equal(requests[0].init.headers['x-github-api-version'], '2022-11-28')
    assert.match(requests[0].init.headers['user-agent'], /dsh-info-card/)
  }
})

test('stars, watchers and forks for the same repository share one GET', async () => {
  let calls = 0
  const { host } = fixture(async () => {
    calls += 1
    return jsonResponse({ stargazers_count: 1, watchers_count: 1, forks_count: 0 })
  })
  const repo = '/iyshe/yuyue-release'
  assert.equal(await call(host, 'stars', repo), 1)
  assert.equal(await call(host, 'watchers', repo), 1)
  assert.equal(await call(host, 'forks', repo), 0)
  assert.equal(calls, 1)
})

test('invalid repository paths fail before any request', async () => {
  const invalid = [
    '', '   ', '/owner', 'owner', '/owner/', '/owner/repo/extra', '/owner/repo?ref=main',
    '/owner/repo#readme', '/ow ner/repo', '/owner/..', '/-owner/repo', '/owner/repo%2Fother',
  ]
  for (const repo of invalid) {
    let calls = 0
    const { host } = fixture(async () => {
      calls += 1
      return jsonResponse({ stargazers_count: 1, watchers_count: 1, forks_count: 0 })
    })
    await assert.rejects(call(host, 'stars', repo), error => error.code === 'invalid-repo')
    assert.equal(calls, 0)
  }
})

test('GitHub failures keep their stable codes instead of returning zero', async () => {
  for (const [status, code] of [[404, 'github-not-found'], [403, 'github-forbidden'], [500, 'github-http-500']]) {
    const { host } = fixture(async () => jsonResponse({ message: 'failed' }, status))
    await assert.rejects(call(host, 'stars', '/iyshe/yuyue-release'), error => error.code === code)
  }
})

test('missing or non-numeric counts fail instead of returning zero', async () => {
  const cases = [
    ['stars', { watchers_count: 1, forks_count: 0 }],
    ['watchers', { stargazers_count: 1, forks_count: 0 }],
    ['forks', { stargazers_count: 1, watchers_count: 1 }],
    ['stars', { stargazers_count: '1', watchers_count: 1, forks_count: 0 }],
    ['stars', { stargazers_count: null, watchers_count: 1, forks_count: 0 }],
    ['stars', { stargazers_count: -1, watchers_count: 1, forks_count: 0 }],
  ]
  for (const [method, body] of cases) {
    const { host } = fixture(async () => jsonResponse(body))
    await assert.rejects(call(host, method, '/iyshe/yuyue-release'), error => error.code === 'github-invalid-response')
  }
})

test('a failed GitHub request is not cached for the next call', async () => {
  let calls = 0
  const { host } = fixture(async () => {
    calls += 1
    return calls === 1
      ? jsonResponse({ message: 'boom' }, 500)
      : jsonResponse({ stargazers_count: 1, watchers_count: 1, forks_count: 0 })
  })
  await assert.rejects(call(host, 'stars', '/iyshe/yuyue-release'), error => error.code === 'github-http-500')
  assert.equal(await call(host, 'stars', '/iyshe/yuyue-release'), 1)
  assert.equal(calls, 2)
})
