import test from 'node:test'
import assert from 'node:assert/strict'
import { literalValues, renderTemplate, renderValue } from '../src/host/core/params.ts'
import { createParamResolver } from '../src/host/core/resolver.ts'

function resolverFor(platforms, options = {}) {
  const runtimes = new Map(platforms.map(platform => [platform.id, { ...platform, label: platform.id, builtin: false }]))
  const env = {
    processEnv: options.processEnv ?? {},
    resolveCredential: async ref => options.secrets?.[ref],
    fetchPolicy: { timeoutMs: 5000 },
  }
  return { resolver: createParamResolver(runtimes, env), env }
}

test('templates replace parameter and environment placeholders', () => {
  assert.equal(renderTemplate('https://x/{param:region}?k={env:KEY}', { region: 'cn', KEY: 'v' }), 'https://x/cn?k=v')
  assert.throws(() => renderTemplate('{param:nope}', {}), error => error.code === 'missing-param')
  assert.throws(() => renderTemplate('{env:NOPE}', {}), error => error.code === 'missing-env')
  assert.equal(renderTemplate('{param:nope}', {}, { loose: true }), '{param:nope}')
})

test('renderValue walks arrays and objects', () => {
  assert.deepEqual(renderValue({ a: '{param:x}', b: ['{param:x}', 2] }, { x: 'v' }), { a: 'v', b: ['v', 2] })
})

test('literal values cover text, boolean, select and env but not expressions', () => {
  const values = literalValues({
    params: [
      { key: 'region', type: 'text', value: 'cn' },
      { key: 'host', type: 'env', env: 'API_HOST' },
      { key: 'digest', type: 'expression', expression: '$md5($demo.region)' },
    ],
  }, { processEnv: { API_HOST: 'api.test' } })
  assert.deepEqual(values, { region: 'cn', host: 'api.test' })
})

test('parameters resolve literals, secrets, env and expressions across platforms', async () => {
  const { resolver } = resolverFor([
    {
      id: 'demo',
      params: [
        { key: 'region', type: 'text', value: 'cn' },
        { key: 'host', type: 'env', env: 'API_HOST' },
        { key: 'key', type: 'secret', ref: 'IC_DEMO' },
        { key: 'digest', type: 'expression', expression: '$md5($demo.region)' },
        { key: 'cross', type: 'expression', expression: '$other.value' },
      ],
    },
    { id: 'other', params: [{ key: 'value', type: 'text', value: 'X' }] },
  ], { processEnv: { API_HOST: 'api.test' }, secrets: { IC_DEMO: 's3cret' } })
  assert.equal(await resolver.resolve('demo', 'region'), 'cn')
  assert.equal(await resolver.resolve('demo', 'host'), 'api.test')
  assert.equal(await resolver.resolve('demo', 'key'), 's3cret')
  assert.equal(await resolver.resolve('demo', 'digest'), '7efdfc94655a25dcea3ec85e9bb703fa')
  assert.equal(await resolver.resolve('demo', 'cross'), 'X')
})

test('a missing secret is reported as an unconfigured parameter', async () => {
  const { resolver } = resolverFor([{ id: 'demo', params: [{ key: 'key', type: 'secret', ref: 'IC_X' }] }])
  await assert.rejects(() => resolver.resolve('demo', 'key'), error => error.code === 'missing-credential' && error.unconfigured === true)
})

test('a missing environment variable is reported', async () => {
  const { resolver } = resolverFor([{ id: 'demo', params: [{ key: 'host', type: 'env', env: 'NOPE' }] }])
  await assert.rejects(() => resolver.resolve('demo', 'host'), error => error.code === 'missing-env')
})

test('expression parameters are memoized per resolver', async () => {
  const { resolver } = resolverFor([{ id: 'demo', params: [{ key: 'rand', type: 'expression', expression: '$randomInt(1, 1000000)' }] }])
  const first = await resolver.resolve('demo', 'rand')
  const second = await resolver.resolve('demo', 'rand')
  assert.equal(first, second)
})

test('a cross-platform parameter cycle is reported', async () => {
  const { resolver } = resolverFor([
    { id: 'a', params: [{ key: 'p', type: 'expression', expression: '$b.q' }] },
    { id: 'b', params: [{ key: 'q', type: 'expression', expression: '$a.p' }] },
  ])
  await assert.rejects(() => resolver.resolve('a', 'p'), error => error.code === 'param-cycle')
})

test('concurrent resolutions of one parameter share the work instead of reporting a cycle', async () => {
  let reads = 0
  let release
  const gate = new Promise(resolve => { release = resolve })
  const runtimes = new Map([['demo', {
    id: 'demo', label: 'demo', builtin: false,
    params: [{ key: 'key', label: 'Key', type: 'secret', ref: 'IC_DEMO' }],
  }]])
  const resolver = createParamResolver(runtimes, {
    processEnv: {},
    resolveCredential: async () => {
      reads += 1
      await gate
      return 's3cret'
    },
  })
  const first = resolver.resolve('demo', 'key')
  const second = resolver.resolve('demo', 'key')
  assert.equal(reads, 1, 'both callers share the credential lookup')
  release()
  assert.deepEqual(await Promise.all([first, second]), ['s3cret', 's3cret'])
  assert.equal(reads, 1)
})

test('a cycle started from two top-level reads is still reported', async () => {
  const runtimes = new Map([
    ['a', { id: 'a', label: 'a', builtin: false, params: [{ key: 'p', label: 'P', type: 'expression', expression: '$b.q' }] }],
    ['b', { id: 'b', label: 'b', builtin: false, params: [{ key: 'q', label: 'Q', type: 'expression', expression: '$a.p' }] }],
  ])
  const resolver = createParamResolver(runtimes, { processEnv: {} })
  const results = await Promise.allSettled([
    resolver.resolve('a', 'p'),
    resolver.resolve('b', 'q'),
  ])
  for (const result of results) {
    assert.equal(result.status, 'rejected')
    assert.equal(result.reason.code, 'param-cycle')
  }
})

test('unknown parameters and platforms are stable errors', async () => {
  const { resolver } = resolverFor([{ id: 'demo', params: [] }])
  await assert.rejects(() => resolver.resolve('demo', 'nope'), error => error.code === 'unknown-param')
  await assert.rejects(() => resolver.resolve('gone', 'x'), error => error.code === 'unknown-platform')
})
